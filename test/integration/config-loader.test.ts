// Vite and Vitest must load their config without writing a temp file into
// node_modules/.vite-temp, which a sandboxed desk can't write to.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("package.json", ROOT)), "utf8")) as {
  scripts: Record<string, string>;
};

const runnerFlag = /(^|\s)--configLoader[ =]runner(\s|$)/;

describe("config loading in package.json scripts", () => {
  for (const name of ["dev:web", "build:web", "build:demo", "preview:demo"]) {
    it(`${name} runs vite with the runner config loader`, () => {
      const script = pkg.scripts[name]!;
      expect(script).toMatch(/^vite\b/);
      expect(script).toMatch(runnerFlag);
    });
  }

  it("test runs vitest with the runner config loader", () => {
    expect(pkg.scripts.test).toMatch(/^vitest\b/);
    expect(pkg.scripts.test).toMatch(runnerFlag);
  });

  it("every script that calls vite or vitest passes the runner loader", () => {
    const offenders = Object.entries(pkg.scripts).filter(
      ([, cmd]) => /(^|\s)vite(st)?(\s|$)/.test(cmd) && !runnerFlag.test(cmd),
    );
    expect(offenders).toEqual([]);
  });

  it("build:demo keeps its demo mode and output directory", () => {
    const script = pkg.scripts["build:demo"]!;
    expect(script).toContain("--mode demo");
    expect(script).toContain("--outDir ../../dist/demo");
    expect(script).toContain("--emptyOutDir");
  });

  it("preview:demo keeps its output directory and port", () => {
    const script = pkg.scripts["preview:demo"]!;
    expect(script).toContain("--outDir ../../dist/demo");
    expect(script).toContain("--port 4173");
  });
});
