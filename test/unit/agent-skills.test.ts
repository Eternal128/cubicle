// Which skills each agent gets, and the skill files themselves: every skill a
// role is promised exists and says what it is, nothing is shipped that no
// role uses, and no skill shows a command a Cubicle agent mustn't run.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import { briefFor, taskSkillsLine } from "../../src/server/core/prompts.js";
import { z } from "zod";
import { createTaskInput } from "../../src/shared/schemas.js";
import { summarizeTool } from "../../src/server/runtime/stream-parser.js";
import { AGENT_SKILL_NAMES, type AgentSkill, packSkillId, skillsFor } from "../../src/shared/agent-skills.js";
import { SKILL_KEYS } from "../../src/shared/skills.js";
import type { Agent } from "../../src/shared/types.js";

const SOURCE = fileURLToPath(new URL("../../agent-skills", import.meta.url));
const SOURCES = [
  "addyosmani/agent-skills",
  "Leonxlnx/taste-skill",
  "VoltAgent/awesome-design-md",
  "anthropics/skills",
  "anthropics/claude-plugins-official",
  "vercel-labs/web-interface-guidelines",
  "vercel-labs/agent-skills",
  "obra/superpowers",
  "wshobson/agents",
  "emilkowalski/skills",
  "pbakaus/impeccable",
  "getsentry/skills",
  "mattpocock/skills",
  "supabase/agent-skills",
];
const read = (skill: string) => readFileSync(join(SOURCE, skill, "SKILL.md"), "utf8");

const agents = initialState("acme", 2, true).agents;
const lead = agents.find((a) => a.role === "lead")!;
const worker = (skill: Agent["skill"]): Agent => ({ ...agents.find((a) => a.role === "worker")!, skill });
const checkerRoles = ["qa", "reviewer", "security", "accessibility", "performance"] as const;

describe("who gets which skills", () => {
  it("gives the lead planning and contracts, never a builder's skills", () => {
    expect(skillsFor(lead)).toEqual(["planning-and-task-breakdown", "spec-writing", "api-and-interface-design", "threat-modeling", "plain-writing"]);
  });

  it("gives every builder the core, with their specialty's skills first", () => {
    const core = ["incremental-implementation", "test-driven-development", "test-quality", "flaky-tests", "verification-before-done", "debugging-and-error-recovery", "code-simplification", "receiving-review", "installed-source", "deprecation-and-migration", "documentation-and-adrs", "security-and-hardening"];
    expect(skillsFor(worker("frontend"))).toEqual([
      "frontend-ui-engineering",
      "frontend-design",
      "design-directions",
      "style-recipes",
      "visual-polish",
      "site-navigation",
      "site-completeness",
      "interface-craft",
      "motion-craft",
      "design-review",
      "craft-floor",
      "redesign-audit",
      "plain-writing",
      "ui-stress-test",
      "aria-patterns",
      "accessibility-engineering",
      "react-performance",
      "react-composition",
      ...core,
    ]);
    expect(skillsFor(worker("backend")).slice(0, 3)).toEqual(["api-and-interface-design", "database-design", "postgres-performance"]);
    expect(skillsFor(worker(null))).toEqual(core);
    for (const skill of SKILL_KEYS) expect(skillsFor(worker(skill)).length, skill).toBeGreaterThan(4);
  });

  it("gives each checker the skill for what it checks", () => {
    expect(skillsFor({ role: "qa", skill: null })[0]).toBe("test-engineering");
    expect(skillsFor({ role: "reviewer", skill: null })[0]).toBe("code-review-and-quality");
    expect(skillsFor({ role: "security", skill: null })).toEqual(["security-and-hardening", "security-review", "threat-modeling", "bug-hunt"]);
    expect(skillsFor({ role: "accessibility", skill: null })).toEqual(["accessibility-engineering", "aria-patterns", "interface-craft"]);
    expect(skillsFor({ role: "performance", skill: null })).toEqual(["performance-optimization", "react-performance", "postgres-performance", "database-design"]);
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
    const credit = /Cubicle's edition of .*?([\w.-]+\/[\w.-]+) \((MIT|Apache-2\.0)\)/.exec(text);
    expect(credit, "credit line: Cubicle's edition of ... owner/repo (licence)").not.toBeNull();
    expect(SOURCES, `unknown source ${credit![1]}`).toContain(credit![1]);
    // Every source but the addyosmani core ships its own licence next to the skill.
    if (credit![1] !== "addyosmani/agent-skills") expect(existsSync(join(SOURCE, skill, "LICENSE")), `${skill}/LICENSE`).toBe(true);
    // A second source named in the credit line ships its licence as LICENSE.<owner>-<repo>.
    const creditLine = text.split("\n").find((line) => line.includes("Cubicle's edition of")) ?? "";
    const others = [...creditLine.matchAll(/([\w.-]+\/[\w.-]+)\)? \((?:MIT|Apache-2\.0)\)/g)].map((m) => m[1]!).filter((repo) => repo !== credit![1]);
    for (const repo of new Set(others)) {
      expect(SOURCES, `unknown source ${repo}`).toContain(repo);
      expect(existsSync(join(SOURCE, skill, `LICENSE.${repo.replace("/", "-")}`)), `${skill}/LICENSE.${repo.replace("/", "-")}`).toBe(true);
    }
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
    expect(briefFor(worker("frontend"), ctx)).toMatch(/1\. get_my_task[^\n]*Then, before you change anything, load with the Skill tool every skill in step 2's list whose moment is in this task: usually two or three, not one \(cubicle:frontend-ui-engineering if none fits\)\./);
    expect(briefFor(worker(null), { ...ctx, skills: false })).not.toContain("load with the Skill tool");
  });

  it("names the skill for each moment that needs one, only to agents that have it", () => {
    const frontend = briefFor(worker("frontend"), ctx);
    expect(frontend).toMatch(/1\. get_my_task[^\n]*For a new site or page, load cubicle:site-completeness: it ships whole/);
    expect(frontend).toMatch(/5\.[^\n]*On a new site or page, check cubicle:site-completeness's table/);
    expect(frontend).toMatch(/1\. get_my_task[^\n]*Also load cubicle:motion-craft: a page judged by its look gets at least frontend-design's motion floor/);
    expect(frontend).toMatch(/1\. get_my_task[^\n]*new or restyled[^\n]*case study[^\n]*load cubicle:frontend-design, then cubicle:design-directions: pick a direction from the catalogue, or keep the site's own if it has one\. Then load cubicle:design-review and write its design plan, with the subject list, before any markup\./);
    expect(frontend).toMatch(/5\. Load cubicle:code-simplification and cut what the diff doesn't need \(dead rules, unused helpers\)\. Load cubicle:verification-before-done and rerun every check you claim\. On a page people judge by its look, run the self-critique in cubicle:design-review\. On UI work, also load cubicle:visual-polish, then cubicle:craft-floor, and score the page\. On a new site or page, check cubicle:site-completeness's table and put each line in a test\. open_pull_request/);
    expect(frontend).toContain("Load cubicle:receiving-review first. Make the changes");

    const backend = briefFor(worker("backend"), ctx);
    expect(backend).toMatch(/5\. Load cubicle:code-simplification and cut what the diff doesn't need \(dead rules, unused helpers\)\. Load cubicle:verification-before-done and rerun every check you claim\. If the change adds config, a migration or a job, or is risky to ship, load cubicle:release-readiness and add ship notes\. open_pull_request/);
    expect(backend).toContain("2. Read the relevant code first. Make the smallest change that fully does the task, matching the project's style. Each moment and its skill (load any you didn't in step 1 when its moment comes up):\n   - calling a library or framework API (check it against the installed version): load cubicle:installed-source\n   - new logic (write the test and see it fail first): load cubicle:test-driven-development");
    expect(backend).toContain("\n   - an HTTP route, an API response or a module's public functions (test them without a port): load cubicle:api-and-interface-design\n   - a schema, migration, index or query: load cubicle:database-design\n   - a slow query or a Postgres index: load cubicle:postgres-performance\n   - sign-in, access, secrets, money or other people's data: load cubicle:security-and-hardening\n   - a new route, form, upload, webhook or sign-in flow that takes input from outside: load cubicle:threat-modeling\n   - a call to another service, a background job or a retry: load cubicle:backend-reliability\n   - logs, metrics or errors someone will debug from: load cubicle:observability-and-instrumentation\n   - timers, clocks or background work in tests, or a test that passes on one run and fails on another: load cubicle:flaky-tests\n   - CI, build scripts or dependencies: load cubicle:ci-cd-and-automation\n   - a README, guide or decision record: load cubicle:documentation-and-adrs\n3. Run");
    expect(frontend).not.toContain("cubicle:release-readiness");
    expect(frontend).toContain("\n   - building or changing UI people use: load cubicle:interface-craft\n   - words people read (headings, page copy, labels, errors): load cubicle:plain-writing\n");
    expect(frontend).toContain("\n   - a widget (dialog, menu, tabs, combobox, disclosure, toast): load cubicle:aria-patterns\n   - a React component's props or structure: load cubicle:react-composition\n");
    expect(frontend).toContain("   - a bug report, a failing test or an error (find the root cause, then write the failing test): load cubicle:debugging-and-error-recovery, then cubicle:test-driven-development");
    expect(frontend).not.toContain("cubicle:database-design");
    expect(frontend).not.toContain("cubicle:e2e-testing");
    // Any builder can be handed a flaky test, so every builder has the skill (run 40: the lead picked it for two builders who lacked it).
    expect(frontend).toContain("   - timers, clocks or background work in tests, or a test that passes on one run and fails on another: load cubicle:flaky-tests");
    expect(backend).not.toContain("cubicle:interface-craft");
    expect(frontend).not.toContain("cubicle:ci-cd-and-automation");
    expect(frontend).toContain("   - a README, guide or decision record: load cubicle:documentation-and-adrs");
    expect(briefFor(lead, ctx)).toMatch(/2\. Create each task[^\n]*Load cubicle:spec-writing before your first create_task\./);
    expect(backend).not.toContain("cubicle:design-review");
    expect(backend).not.toContain("cubicle:craft-floor");

    const qa = briefFor({ ...worker(null), role: "qa" }, ctx);
    expect(qa).toMatch(/2\. Load cubicle:bug-hunt to find what is likely broken\. Before you write tests, load cubicle:test-engineering, then cubicle:test-quality\. If the change/);
    expect(qa).toMatch(/5\. Load cubicle:verification-before-done before you report\. report_tests/);
    expect(qa).toContain("load cubicle:test-engineering, then cubicle:test-quality. If the change has one of these, load its skill too:\n   - a page or a flow people click through, in a repo with a browser test runner: load cubicle:e2e-testing");
    expect(qa).toContain("   - anything timed, concurrent or run in the background (and any test that passes on one run and fails on another): load cubicle:flaky-tests\n");
    expect(qa).toContain("   - a failure whose cause the output doesn't show: load cubicle:debugging-and-error-recovery\n   Write tests that check the spec");
    expect(briefFor({ ...worker(null), role: "qa" }, { ...ctx, skills: false })).toContain("2. Write tests that check the spec");

    const reviewer = briefFor({ ...worker(null), role: "reviewer" }, ctx);
    expect(reviewer).toContain("Load cubicle:code-review-and-quality, then cubicle:bug-hunt before you judge. If the change touches what people see, also load cubicle:craft-floor. If it is a page people judge by its look, load cubicle:design-review too. If it builds a new site or page, load cubicle:site-completeness and check its table. If it adds or changes tests, also load cubicle:test-quality.");
    expect(briefFor({ ...worker(null), role: "security" }, ctx)).toContain("Load cubicle:security-review, then cubicle:threat-modeling before you judge.");

    // Every skill a step names is one that role really has.
    for (const agent of [lead, worker("frontend"), worker("backend"), worker("docs"), ...checkerRoles.map((role) => ({ ...worker(null), role }))]) {
      for (const [, skill] of briefFor(agent, ctx).matchAll(/load (?:cubicle:)?([a-z-]+)/gi)) {
        if (AGENT_SKILL_NAMES.includes(skill as AgentSkill)) expect(skillsFor(agent), `${agent.role}: ${skill}`).toContain(skill);
      }
    }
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

describe("the skills a lead picks for a task", () => {
  const spec = { goal: "g", acceptance: ["a"], edgeCases: [], risk: "low" as const, riskReasons: [], files: [], rules: [], skills: ["test-engineering", "interface-craft"] as AgentSkill[] };
  const qa = { role: "qa" as const, skill: null };

  it("names, for each agent, only the picked skills it has, in the words for its job", () => {
    expect(taskSkillsLine(spec, qa)).toBe("Skills your lead picked for this task: load cubicle:test-engineering with the Skill tool before you write tests.");
    expect(taskSkillsLine(spec, { role: "worker", skill: "frontend" })).toBe(
      "Skills your lead picked for this task: load cubicle:interface-craft with the Skill tool before you change anything. Before open_pull_request, load cubicle:code-simplification, then cubicle:visual-polish, then cubicle:craft-floor, then cubicle:verification-before-done.",
    );
    // No UI pick: the passes before the pull request leave out the UI ones.
    expect(taskSkillsLine({ ...spec, skills: ["backend-reliability"] }, { role: "worker", skill: "backend" })).toBe(
      "Skills your lead picked for this task: load cubicle:backend-reliability with the Skill tool before you change anything. Before open_pull_request, load cubicle:code-simplification, then cubicle:verification-before-done.",
    );
    expect(taskSkillsLine(spec, { role: "security", skill: null })).toBe("");
    expect(taskSkillsLine(spec, qa, false)).toBe("");
    expect(taskSkillsLine({ ...spec, skills: undefined }, qa)).toBe("");
  });

  it("accepts only skills that exist, at most six", () => {
    const input = z.object(createTaskInput);
    const task = { title: "t", description: "d", goal: "g", acceptance: ["a"], risk: "low" };
    expect(input.safeParse({ ...task, skills: ["interface-craft", "database-design"] }).success).toBe(true);
    expect(input.safeParse({ ...task, skills: ["cubicle:interface-craft"] }).success).toBe(false);
    expect(input.safeParse({ ...task, skills: ["make-it-pop"] }).success).toBe(false);
    expect(input.safeParse({ ...task, skills: AGENT_SKILL_NAMES.slice(0, 7) }).success).toBe(false);
  });

  it("gives the lead every moment and its skill to pick from, unless skills are off", () => {
    const lead = agents.find((a) => a.role === "lead");
    const ctx = { repoName: "acme", leadName: lead!.name, workers: [], cwd: "/repo" };
    const brief = briefFor(lead!, ctx);
    expect(brief).toContain("In each task's skills, name the two to four skills the builder should load first");
    expect(brief).toContain("   - a widget (dialog, menu, tabs, combobox, disclosure, toast): aria-patterns\n");
    expect(brief).toContain("   - a call to another service, a background job or a retry: backend-reliability\n");
    expect(briefFor(lead!, { ...ctx, skills: false })).not.toContain("In each task's skills");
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
