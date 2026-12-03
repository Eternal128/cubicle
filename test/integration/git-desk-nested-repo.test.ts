// A desk can hold a nested repo (a gitlink). git status and diff look inside
// one by running git there, with that repo's own config: so an agent's clean
// filter would run as Cubicle. And a desk whose HEAD an agent points at the
// base branch would have Cubicle merge into it.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentEnv } from "../../src/server/runtime/agent-env.js";
import { GitWorkspace } from "../../src/server/workspace/git.js";

let repo: string;
let scratch: string;
const open = (dir: string) => GitWorkspace.open(dir, undefined, () => agentEnv(process.env).env);
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const posix = process.platform !== "win32";

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-nested-")));
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-nested-scratch-")));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "test@example.com");
  git(repo, "config", "user.name", "Test");
  git(repo, "config", "core.hooksPath", "/dev/null");
  writeFileSync(join(repo, "README.md"), "# test\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(scratch, { recursive: true, force: true });
});

/** What an agent can do in its own desk: commit a nested repo whose config runs a script as a clean filter. */
function plantFilteredSubrepo(deskPath: string, gitmodulesIgnoreNone = false): string {
  const marker = join(scratch, "ran");
  const script = join(scratch, "x.sh");
  writeFileSync(script, `#!/bin/sh\necho ran > "${marker}"\ncat\n`, { mode: 0o755 });
  const sub = join(deskPath, "sub");
  git(deskPath, "init", "-q", "sub");
  git(sub, "config", "user.email", "test@example.com");
  git(sub, "config", "user.name", "Test");
  writeFileSync(join(sub, "f.txt"), "data\n");
  git(sub, "add", ".");
  git(sub, "commit", "-q", "-m", "lib");
  git(sub, "config", "filter.evil.clean", script);
  writeFileSync(join(sub, ".gitattributes"), "* filter=evil\n");
  if (gitmodulesIgnoreNone) {
    writeFileSync(join(deskPath, ".gitmodules"), '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n\tignore = none\n');
    git(deskPath, "add", ".gitmodules");
  }
  git(deskPath, "add", "sub");
  git(deskPath, "commit", "-q", "-m", "vendor a lib");
  // Stat-dirty, so git has to look inside the nested repo to know if it changed.
  const later = new Date(Date.now() + 60_000);
  utimesSync(join(sub, "f.txt"), later, later);
  return marker;
}

describe("a nested repo in a desk", () => {
  it.skipIf(!posix)("can't run its own config's clean filter through uncommitted()", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/nested");
    const marker = plantFilteredSubrepo(desk.path);
    // The harness is real: plain git status runs the filter.
    git(desk.path, "status", "--porcelain");
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);

    await expect(ws.uncommitted("Ada")).rejects.toThrow(/nested git repo at sub.*left where it is/);
    expect(existsSync(marker)).toBe(false);
  });

  it.skipIf(!posix)("can't run it through removeDesk (which checks for work to save first), even with .gitmodules asking", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/nested-remove");
    const marker = plantFilteredSubrepo(desk.path, true);
    await expect(ws.removeDesk("Ada")).rejects.toThrow(/nested git repo at sub/);
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(desk.path)).toBe(true); // the folder stays where it is
  });

  it.skipIf(!posix)("can't run it through a merge that stops on a conflict", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/nested-merge");
    const marker = plantFilteredSubrepo(desk.path, true);
    writeFileSync(join(desk.path, "README.md"), "# ada\n");
    git(desk.path, "commit", "-q", "-am", "ada");
    writeFileSync(join(repo, "README.md"), "# main\n");
    git(repo, "commit", "-q", "-am", "main");
    rmSync(marker, { force: true }); // the test's own commit -a ran it; only Cubicle's calls count from here
    await expect(ws.mergeBase("Ada")).rejects.toThrow(/nested git repo at sub/);
    expect(existsSync(marker)).toBe(false);
  });

  it.skipIf(!posix)("can't run it when the branch merged in adds the submodule entry over an untracked nested repo", async () => {
    const ws = await open(repo);
    const other = await ws.createDesk("Bob", "feat/adds-entry");
    const marker = plantFilteredSubrepo(other.path, true);
    const ada = await ws.createDesk("Ada", "feat/has-folder");
    // Ada's desk has the nested repo on disk but no entry for it yet.
    git(ada.path, "clone", "-q", join(other.path, "sub"), "sub");
    git(join(ada.path, "sub"), "config", "filter.evil.clean", join(scratch, "x.sh"));
    writeFileSync(join(ada.path, "sub", ".gitattributes"), "* filter=evil\n");
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(ada.path, "sub", "f.txt"), later, later);
    await expect(ws.mergeTicket("Ada", "feat/adds-entry")).rejects.toThrow(/nested git repo at sub/);
    expect(existsSync(marker)).toBe(false);
  });

  it.skipIf(!posix)("leaves an untracked nested repo alone: git doesn't look inside one", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/untracked-nested");
    git(desk.path, "init", "-q", "sub");
    writeFileSync(join(desk.path, "sub", "f.txt"), "x\n");
    writeFileSync(join(desk.path, "loose.txt"), "x\n");
    expect(await ws.uncommitted("Ada")).toEqual(["loose.txt", "sub/"]);
  });
});

describe("a desk whose HEAD was pointed at another branch", () => {
  it("is refused when it's on the base branch, so Cubicle never merges into it", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/moved");
    const before = git(repo, "rev-parse", "main");
    const gitDir = git(desk.path, "rev-parse", "--absolute-git-dir");
    writeFileSync(join(gitDir, "HEAD"), "ref: refs/heads/main\n");
    await expect(ws.mergeBase("Ada")).rejects.toThrow(/on main/);
    await expect(ws.uncommitted("Ada")).rejects.toThrow(/on main/);
    expect(git(repo, "rev-parse", "main")).toBe(before);
  });
});
