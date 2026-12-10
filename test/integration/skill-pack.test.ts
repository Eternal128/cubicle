// The plugin folder each agent's skills reach Claude Code in, built on disk,
// and the argument that hands it over.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import { claudeArgs } from "../../src/server/runtime/claude-code.js";
import { packRules, SKILLS_SOURCE, skillPack } from "../../src/server/runtime/skill-pack.js";
import { type AgentSkill, skillsFor } from "../../src/shared/agent-skills.js";

const run = promisify(execFile);

/** Deletes every file under a folder and keeps the folders, as macOS's temp cleaner does. */
function purgeFiles(dir: string): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) purgeFiles(path);
    else unlinkSync(path);
  }
}

/** Builds the same pack from several separate processes at once and returns the folder each one got. */
async function buildAtOnce(count: number, source: string, packs: string): Promise<string[]> {
  const module = resolve("src/server/runtime/skill-pack.ts");
  const script = `const { skillPack } = await import(${JSON.stringify(module)});
process.stdout.write(skillPack(["test-driven-development", "code-review-and-quality"], ${JSON.stringify(source)}, ${JSON.stringify(packs)}) ?? "");`;
  const outputs = await Promise.all(
    Array.from({ length: count }, () => run(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script])),
  );
  return outputs.map((o) => o.stdout);
}

/** Whether a pack holds its manifest and every file of each skill. */
function complete(dir: string, skills: AgentSkill[]): boolean {
  if (!existsSync(join(dir, ".claude-plugin", "plugin.json"))) return false;
  return skills.every((s) => ["SKILL.md", "references/notes.md"].every((f) => existsSync(join(dir, "skills", s, f))));
}

function fakeSource(): string {
  const dir = mkdtempSync(join(tmpdir(), "cubicle-skills-src-"));
  for (const skill of ["test-driven-development", "code-review-and-quality"]) {
    mkdirSync(join(dir, skill, "references"), { recursive: true });
    writeFileSync(join(dir, skill, "SKILL.md"), `---\nname: ${skill}\ndescription: x\n---\n`);
    writeFileSync(join(dir, skill, "references", "notes.md"), "notes");
  }
  return dir;
}

describe("skillPack", () => {
  it("builds a plugin named cubicle with only the skills asked for, and reuses it", () => {
    const source = fakeSource();
    const packs = mkdtempSync(join(tmpdir(), "cubicle-packs-"));
    const dir = skillPack(["test-driven-development"], source, packs)!;
    expect(JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf8"))).toMatchObject({ name: "cubicle" });
    expect(readdirSync(join(dir, "skills"))).toEqual(["test-driven-development"]);
    expect(existsSync(join(dir, "skills", "test-driven-development", "references", "notes.md"))).toBe(true);
    expect(skillPack(["test-driven-development"], source, packs)).toBe(dir);
    expect(readdirSync(packs)).toHaveLength(1);
  });

  it("builds a new pack when a skill's text changes, so an upgrade never runs on old skills", () => {
    const source = fakeSource();
    const packs = mkdtempSync(join(tmpdir(), "cubicle-packs-"));
    const before = skillPack(["code-review-and-quality"], source, packs);
    writeFileSync(join(source, "code-review-and-quality", "SKILL.md"), "---\nname: code-review-and-quality\ndescription: y\n---\n");
    expect(skillPack(["code-review-and-quality"], source, packs)).not.toBe(before);
  });

  it("rebuilds a pack whose files were purged and only its folders are left", () => {
    const source = fakeSource();
    const packs = mkdtempSync(join(tmpdir(), "cubicle-packs-"));
    const skills: AgentSkill[] = ["test-driven-development", "code-review-and-quality"];
    const dir = skillPack(skills, source, packs)!;
    purgeFiles(dir);
    expect(existsSync(join(dir, "skills", "test-driven-development"))).toBe(true);
    expect(complete(dir, skills)).toBe(false);

    expect(skillPack(skills, source, packs)).toBe(dir);
    expect(complete(dir, skills)).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf8"))).toMatchObject({ name: "cubicle" });
    expect(readFileSync(join(dir, "skills", "code-review-and-quality", "SKILL.md"), "utf8")).toContain("name: code-review-and-quality");
    expect(readdirSync(packs)).toEqual([dir.split("/").pop()]);
  });

  it("puts back a single missing skill even when the manifest survived", () => {
    const source = fakeSource();
    const packs = mkdtempSync(join(tmpdir(), "cubicle-packs-"));
    const dir = skillPack(["test-driven-development"], source, packs)!;
    unlinkSync(join(dir, "skills", "test-driven-development", "SKILL.md"));
    expect(skillPack(["test-driven-development"], source, packs)).toBe(dir);
    expect(complete(dir, ["test-driven-development"])).toBe(true);
  });

  it("reuses a complete pack without rewriting its files, and touches them so the purge leaves them alone", () => {
    const source = fakeSource();
    const packs = mkdtempSync(join(tmpdir(), "cubicle-packs-"));
    const dir = skillPack(["test-driven-development"], source, packs)!;
    const skill = join(dir, "skills", "test-driven-development", "SKILL.md");
    const before = statSync(skill);
    const old = new Date("2026-01-01T00:00:00Z");
    utimesSync(skill, old, old);

    expect(skillPack(["test-driven-development"], source, packs)).toBe(dir);
    const after = statSync(skill);
    expect(after.ino).toBe(before.ino);
    expect(after.atimeMs).toBeGreaterThan(old.getTime());
    expect(readdirSync(packs)).toHaveLength(1);
  });

  it("ends with one complete pack when several processes build it at once", async () => {
    const source = fakeSource();
    const packs = mkdtempSync(join(tmpdir(), "cubicle-packs-"));
    const skills: AgentSkill[] = ["test-driven-development", "code-review-and-quality"];
    const dirs = await buildAtOnce(6, source, packs);
    expect(new Set(dirs).size).toBe(1);
    expect(readdirSync(packs)).toEqual([dirs[0]!.split("/").pop()]);
    expect(complete(dirs[0]!, skills)).toBe(true);
  });

  it("ends with one complete pack when several processes heal the same purged pack at once", async () => {
    const source = fakeSource();
    const packs = mkdtempSync(join(tmpdir(), "cubicle-packs-"));
    const skills: AgentSkill[] = ["test-driven-development", "code-review-and-quality"];
    const dir = skillPack(skills, source, packs)!;
    purgeFiles(dir);
    const dirs = await buildAtOnce(6, source, packs);
    expect(dirs.every((d) => d === dir)).toBe(true);
    expect(readdirSync(packs)).toEqual([dir.split("/").pop()]);
    expect(complete(dir, skills)).toBe(true);
    // No half-written scratch files left behind beside the real ones.
    expect(readdirSync(join(dir, "skills", "test-driven-development"))).toEqual(["SKILL.md", "references"]);
  });

  it("gives no pack when there's nothing to load, or a skill is missing", () => {
    const source = fakeSource();
    expect(skillPack([], source)).toBeNull();
    expect(skillPack(["performance-optimization"], source)).toBeNull();
  });

  it("finds Cubicle's own skills for every role", () => {
    const packs = mkdtempSync(join(tmpdir(), "cubicle-packs-"));
    for (const agent of initialState("acme", 5, true).agents) {
      const dir = skillPack(skillsFor(agent), SKILLS_SOURCE, packs);
      expect(dir, agent.name).not.toBeNull();
      expect(readdirSync(join(dir!, "skills")).sort()).toEqual([...skillsFor(agent)].sort());
    }
  });
});

describe("claudeArgs and skills", () => {
  const lead = initialState("acme", 1, false).agents[0]!;
  const base = { brief: "b", cwd: "/repo", mcpUrl: "http://127.0.0.1:4747/mcp/lead", budgetUsd: 1, agent: lead };

  it("hands the agent its pack and lets even read-only roles load a skill", () => {
    const args = claudeArgs(base, "/tmp/mcp.json", {}, "/tmp/packs/abc");
    expect(args[args.indexOf("--plugin-dir") + 1]).toBe("/tmp/packs/abc");
    expect(args.slice(args.indexOf("--allowedTools") + 1, args.indexOf("--disallowedTools"))).toContain("Skill");
  });

  it("lets the agent read its pack's files (an icon pack) but never edit them", () => {
    const args = claudeArgs(base, "/tmp/mcp.json", {}, "/tmp/packs/abc");
    expect(args.slice(args.indexOf("--allowedTools") + 1, args.indexOf("--disallowedTools"))).toContain("Read(//tmp/packs/abc/**)");
    expect(args.slice(args.indexOf("--disallowedTools") + 1)).toContain("Edit(//tmp/packs/abc/**)");
    expect(claudeArgs(base, "/tmp/mcp.json").join(" ")).not.toContain("packs/abc");
    // Claude Code refuses a read outside its working folders before it looks at the rules, so the pack is one.
    expect(args[args.indexOf("--add-dir") + 1]).toBe("/tmp/packs/abc");
  });

  it("allows the pack by the path it was given and by its real path, which differ under a symlinked temp folder", () => {
    const root = mkdtempSync(join(tmpdir(), "cubicle-pack-link-"));
    mkdirSync(join(root, "real"));
    symlinkSync(join(root, "real"), join(root, "link"));
    const { allow, deny } = packRules(join(root, "link"));
    const real = realpathSync(join(root, "real"));
    expect(allow).toEqual(expect.arrayContaining([`Read(/${join(root, "link")}/**)`, `Read(/${real}/**)`]));
    expect(deny).toEqual(expect.arrayContaining([`Edit(/${join(root, "link")}/**)`, `Edit(/${real}/**)`]));
  });

  it("passes no plugin when there's no pack", () => {
    expect(claudeArgs(base, "/tmp/mcp.json")).not.toContain("--plugin-dir");
  });
});
