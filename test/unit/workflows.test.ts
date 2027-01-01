// The rules our GitHub workflows must keep, read from the files as text: what
// may publish, what it may run, and the check names the branch ruleset needs.
// Nothing here talks to GitHub.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), "utf8");
const ci = read("ci.yml");
const release = read("release.yml");

/** Each job's text by its key: the lines under `jobs:` from one two-space key to the next. */
function jobs(workflow: string): Record<string, string> {
  const body = workflow.slice(workflow.indexOf("\njobs:\n") + "\njobs:\n".length);
  const parts = body.split(/^ {2}([\w-]+):\n/m).slice(1);
  return Object.fromEntries(parts.flatMap((part, i) => (i % 2 === 0 ? [[part, parts[i + 1]!]] : [])));
}
/** Without comments, so a rule can't be met (or broken) by prose. */
const code = (text: string) => text.replace(/^\s*#.*$/gm, "");

describe("the GitHub workflows", () => {
  it("pin every action to a commit, since a tag can be moved", () => {
    const uses = [...`${ci}\n${release}`.matchAll(/uses: (\S+)/g)].map((m) => m[1]!).filter((u) => !u.startsWith("./"));
    expect(uses.length).toBeGreaterThan(5);
    for (const use of uses) expect(use).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/);
  });

  it("keep the check names the branch ruleset requires", () => {
    const { check, e2e } = jobs(ci);
    expect(check).toContain("name: Typecheck, test, build\n");
    expect(check).toMatch(/matrix:\n\s+node: \[22, 24\]\n/);
    expect(e2e).toContain("name: Browser test (demo)\n");
  });

  it("test the oldest Node.js package.json allows, and macOS, with the package installed", () => {
    const { supported } = jobs(ci);
    const { engines } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { engines: { node: string } };
    expect(supported).toContain(`node: ${engines.node.replace(">=", "")}.0 }`);
    expect(supported).toContain("os: macos-latest");
    expect(supported).toContain("scripts/smoke-package.mjs");
  });
});

describe("the release workflow", () => {
  const all = jobs(release);

  it("gives write access only to the two publishing jobs, one right each", () => {
    expect(release.slice(0, release.indexOf("\njobs:\n"))).toMatch(/^permissions:\n {2}contents: read$/m);
    const rights = Object.entries(all).flatMap(([name, job]) => [...code(job).matchAll(/([\w-]+): write/g)].map((m) => `${name} ${m[1]}`));
    expect(rights).toEqual(["npm id-token", "github contents"]);
  });

  it("runs none of the repo's code or dependencies where it can publish", () => {
    for (const name of ["npm", "github"]) expect(code(all[name]!), name).not.toMatch(/npm (ci|test|run|pack)|npm install(?! -g npm@11)|node scripts|npx/);
    expect(all.npm).toContain("npm publish --access public --provenance --ignore-scripts");
  });

  it("publishes only after CI and the smoke test, and only a commit that's on main", () => {
    expect(all.ci).toContain("uses: ./.github/workflows/ci.yml");
    expect(all.package).toContain("needs: ci\n");
    expect(all.package).toContain("scripts/smoke-package.mjs");
    expect(all.npm).toContain("needs: package\n");
    expect(all.github).toContain("needs: npm\n");
    const npm = code(all.npm!);
    expect(npm).toMatch(/merge-base --is-ancestor "\$GITHUB_SHA" origin\/main/);
    expect(npm.indexOf("merge-base")).toBeLessThan(npm.indexOf("npm publish"));
  });
});
