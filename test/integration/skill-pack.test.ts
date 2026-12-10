// The plugin folder each agent's skills reach Claude Code in, built on disk,
// and the argument that hands it over.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import { claudeArgs } from "../../src/server/runtime/claude-code.js";
import { packRules, SKILLS_SOURCE, skillPack } from "../../src/server/runtime/skill-pack.js";
import { skillsFor } from "../../src/shared/agent-skills.js";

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
