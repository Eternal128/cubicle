// What `npm install` of a release gets: the right files, and nothing that can
// break the install. No network: npm pack runs locally.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PREPARE = fileURLToPath(new URL("../../scripts/prepare.mjs", import.meta.url));

describe("the published package", () => {
  it("ships the CLI, the server, the runner, the UI and the agents' skills, but not the hosted demo or the source", () => {
    // Its own npm cache: in an agent's sandbox, ~/.npm can't be written.
    const cache = mkdtempSync(`${tmpdir()}/cubicle-npm-cache-`);
    const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts", "--cache", cache], { cwd: ROOT, encoding: "utf8" });
    // npm 10 runs prepare even with --ignore-scripts and prints the build first: read from the JSON on.
    const start = out.search(/^\[$/m);
    expect(start, `npm pack printed no JSON:\n${out.slice(0, 500)}`).toBeGreaterThanOrEqual(0);
    const json = out.slice(start);
    const files = (JSON.parse(json) as { files: { path: string }[] }[])[0]!.files.map((f) => f.path);
    for (const needed of ["package.json", "dist/server/cli.js", "dist/server/runtime/runner.js", "scripts/prepare.mjs"]) {
      expect(files, needed).toContain(needed);
    }
    expect(files.some((f) => f.startsWith("dist/web/"))).toBe(true);
    // The agents' skills (Cubicle's editions of agent-skills) and their licence.
    expect(files).toEqual(expect.arrayContaining(["agent-skills/LICENSE", "agent-skills/code-review-and-quality/SKILL.md"]));
    expect(files.filter((f) => f.startsWith("dist/demo/") || f.startsWith("src/") || f.startsWith("test/"))).toEqual([]);
  }, 60_000);

  it("prepare does nothing in an installed package, so it can't break an install", () => {
    const installed = mkdtempSync(`${tmpdir()}/cubicle-installed-`); // no src/: like node_modules/cubicle-ai
    const out = execFileSync(process.execPath, [PREPARE], { cwd: installed, encoding: "utf8" });
    expect(out).toBe("");
  });
});
