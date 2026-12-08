// Which skills each agent gets, and the skill files themselves: every skill a
// role is promised exists and says what it is, nothing is shipped that no
// role uses, and no skill shows a command a Cubicle agent mustn't run.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import { briefFor } from "../../src/server/core/prompts.js";
import { summarizeTool } from "../../src/server/runtime/stream-parser.js";
import { AGENT_SKILL_NAMES, packSkillId, skillsFor } from "../../src/shared/agent-skills.js";
import { SKILL_KEYS } from "../../src/shared/skills.js";
import type { Agent } from "../../src/shared/types.js";

const SOURCE = fileURLToPath(new URL("../../agent-skills", import.meta.url));
const read = (skill: string) => readFileSync(join(SOURCE, skill, "SKILL.md"), "utf8");

const agents = initialState("acme", 2, true).agents;
const lead = agents.find((a) => a.role === "lead")!;
const worker = (skill: Agent["skill"]): Agent => ({ ...agents.find((a) => a.role === "worker")!, skill });
const checkerRoles = ["qa", "reviewer", "security", "accessibility", "performance"] as const;

describe("who gets which skills", () => {
  it("gives the lead planning and contracts, never a builder's skills", () => {
    expect(skillsFor(lead)).toEqual(["planning-and-task-breakdown", "api-and-interface-design"]);
  });

  it("gives every builder the core, with their specialty's skills first", () => {
    expect(skillsFor(worker("frontend"))).toEqual([
      "frontend-ui-engineering",
      "frontend-design",
      "design-directions",
      "accessibility-engineering",
      "incremental-implementation",
      "test-driven-development",
      "debugging-and-error-recovery",
      "code-simplification",
    ]);
    expect(skillsFor(worker(null))).toEqual(["incremental-implementation", "test-driven-development", "debugging-and-error-recovery", "code-simplification"]);
    for (const skill of SKILL_KEYS) expect(skillsFor(worker(skill)).length, skill).toBeGreaterThan(4);
  });

  it("gives each checker the skill for what it checks", () => {
    expect(skillsFor({ role: "qa", skill: null })[0]).toBe("test-engineering");
    expect(skillsFor({ role: "reviewer", skill: null })[0]).toBe("code-review-and-quality");
    expect(skillsFor({ role: "security", skill: null })).toEqual(["security-and-hardening"]);
    expect(skillsFor({ role: "accessibility", skill: null })).toEqual(["accessibility-engineering"]);
    expect(skillsFor({ role: "performance", skill: null })).toEqual(["performance-optimization"]);
  });

  it("uses every skill it ships, and ships every skill it promises", () => {
    const used = new Set([lead, ...SKILL_KEYS.map(worker), worker(null), ...checkerRoles.map((role) => ({ role, skill: null }))].flatMap(skillsFor));
    expect([...used].sort()).toEqual([...AGENT_SKILL_NAMES].sort());
    const folders = readdirSync(SOURCE, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    expect(folders.sort()).toEqual([...AGENT_SKILL_NAMES].sort());
  });
});

describe("the skill files", () => {
  it.each(AGENT_SKILL_NAMES)("%s has its name, a description and its source", (skill) => {
    const text = read(skill);
    const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(text);
    expect(front, "frontmatter: name, then description").not.toBeNull();
    expect(front![1]).toBe(skill);
    expect(front![2]!.length).toBeLessThanOrEqual(1024);
    expect(text).toMatch(/Cubicle's edition of .*(addyosmani\/agent-skills|Leonxlnx\/taste-skill|VoltAgent\/awesome-design-md).*\(MIT\)/);
    expect(text).toMatch(/brief/);
    expect(Buffer.byteLength(text)).toBeLessThan(12_000);
  });

  // Commands shown in a skill (in backticks or a code block) are ones an agent may copy.
  // A line that says not to run something ("never", "don't", "not") may name it.
  const FORBIDDEN: [string, RegExp][] = [
    ["chained commands", /&&|\|\||\$\(/],
    ["git commands no agent may run", /\bgit (push|merge|rebase|bisect|blame|reset|stash|switch|checkout|tag|worktree|rev-parse|merge-base)\b/],
    ["downloading tools", /\bnpx (--yes |-y )?(@axe-core|axe|pa11y|lighthouse|lhci|@lhci|bundlesize|migrate-check|vercel|webpack-bundle-analyzer)/],
    ["installing tools", /\b(npm (i|install) -g|pipx install|brew install|pip install (?!-r)|npm audit)/],
    ["AI attribution", /Co-Authored-By|Generated with/i],
  ];
  const NEGATED = /\b(never|don't|do not|not|no|instead of|rather than|can't|cannot|mustn't|isn't|forbidden|banned|refuses?)\b/i;

  function commandLines(text: string): string[] {
    const lines: string[] = [];
    let fenced = false;
    for (const line of text.split("\n")) {
      if (line.trimStart().startsWith("```")) {
        fenced = !fenced;
        continue;
      }
      if (fenced) lines.push(line);
      else if (/`[^`]+`/.test(line) && !NEGATED.test(line)) lines.push(...(line.match(/`[^`]+`/g) ?? []));
    }
    return lines;
  }

  it.each(AGENT_SKILL_NAMES)("%s shows no command a Cubicle agent mustn't run", (skill) => {
    const hits = commandLines(read(skill)).flatMap((line) => FORBIDDEN.filter(([, re]) => re.test(line)).map(([why]) => `${why}: ${line.trim()}`));
    expect(hits).toEqual([]);
  });

  it.each(AGENT_SKILL_NAMES)("%s never tells an agent to stop and wait for a person mid-turn", (skill) => {
    expect(read(skill)).not.toMatch(/correct me now|STOP YOUR TURN|wait for (the user|their|a) (reply|answer|approval)|AskUserQuestion/i);
  });
});

describe("the briefs", () => {
  const ctx = { repoName: "acme", leadName: lead.name, workers: agents.filter((a) => a.role === "worker"), cwd: "/repo" };

  it("lists each agent's own skills by the name Claude Code loads them by, and says the brief wins", () => {
    for (const agent of [lead, worker("backend"), ...checkerRoles.map((role) => ({ ...worker(null), role }))]) {
      const brief = briefFor(agent, ctx);
      for (const skill of skillsFor(agent)) expect(brief, `${agent.role}: ${skill}`).toContain(`- ${packSkillId(skill)}: `);
      expect(brief).toContain("Where a skill and this brief disagree, this brief wins.");
    }
    expect(briefFor(lead, ctx)).not.toContain("cubicle:incremental-implementation");
  });

  it("makes loading a skill a step in a builder's task, not just a suggestion", () => {
    expect(briefFor(worker("frontend"), ctx)).toMatch(/1\. get_my_task[^\n]*Then load the skill that fits the task with the Skill tool \(cubicle:frontend-ui-engineering if nothing fits better\) before you change anything\./);
    expect(briefFor(worker(null), { ...ctx, skills: false })).not.toContain("Then load the skill");
  });

  it("leaves the skills out when they're turned off", () => {
    for (const agent of [lead, worker("frontend"), { ...worker(null), role: "qa" as const }, { ...worker(null), role: "reviewer" as const }]) {
      const brief = briefFor(agent, { ...ctx, skills: false });
      expect(brief).not.toContain("Your skills");
      expect(brief).not.toContain("cubicle:");
      expect(brief).not.toMatch(/\n\n\n/);
    }
  });
});

describe("the office's words for loading a skill", () => {
  it("names the skill without its pack", () => {
    expect(summarizeTool("Skill", { skill: "cubicle:test-driven-development" })).toBe("Reading the test driven development skill");
  });
});

describe("the skills are where the package expects them", () => {
  it("has a README and the MIT notice next to them", () => {
    expect(existsSync(join(SOURCE, "..", "agent-skills", "README.md"))).toBe(true);
    expect(readFileSync(join(SOURCE, "LICENSE"), "utf8")).toContain("Copyright (c) 2025 Addy Osmani");
  });

  it("keeps frontend-design's core moves, so a later trim can't quietly drop the taste", () => {
    const text = read("frontend-design");
    for (const rule of ["Design read:", "Variance", "exactly one accent", "One radius system", "At most 4 text elements", "No row of three equal feature cards", "No em or en dashes", "AI tells to take out", "Before you finish"]) {
      expect(text, rule).toContain(rule);
    }
    expect(text).not.toMatch(/[\u2013\u2014]/);
  });

  it("keeps design-directions varied and brand-free", () => {
    const text = read("design-directions");
    const directions = text.match(/^\*\*\d+\. [^*]+\*\*/gm) ?? [];
    expect(directions.length).toBeGreaterThanOrEqual(12);
    for (const rule of ["How to pick", "Direction:", "Never copy a brand", "least likely"]) expect(text, rule).toContain(rule);
    for (const block of text.split(/^\*\*\d+\. /m).slice(1)) {
      for (const part of ["Fits:", "Type:", "Color:", "Shape:", "Signature:"]) expect(block, `${block.slice(0, 30)}: ${part}`).toContain(part);
    }
    expect(text).not.toMatch(/[\u2013\u2014]/);
    expect(read("frontend-design")).toContain("cubicle:design-directions");
  });

  it("keeps the awesome-design-md notice with the skill drawn from it", () => {
    expect(read("design-directions")).toContain("VoltAgent/awesome-design-md (MIT)");
    expect(readFileSync(join(SOURCE, "design-directions", "LICENSE"), "utf8")).toContain("Copyright (c) 2026 VoltAgent");
  });

  it("keeps the taste-skill notice with the skill drawn from it", () => {
    expect(read("frontend-design")).toContain("Leonxlnx/taste-skill (MIT)");
    expect(readFileSync(join(SOURCE, "frontend-design", "LICENSE"), "utf8")).toContain("Copyright (c) 2026 Leonxlnx");
  });
});
