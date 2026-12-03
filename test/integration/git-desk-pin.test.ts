// A desk's .git can be swapped after the trust check passed. Every git call that follows
// the check must run on the folders the check saw, not on whatever .git says by then.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentEnv } from "../../src/server/runtime/agent-env.js";
import { GitWorkspace, checkDesk, deskGit } from "../../src/server/workspace/git.js";

let repo: string;
let scratch: string;
const open = (dir: string) => GitWorkspace.open(dir, undefined, () => agentEnv(process.env).env);
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const posix = process.platform !== "win32";

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-pin-")));
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-pin-scratch-")));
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

/**
 * What a hostile agent does while it runs: flips .git to a folder of its own whose
 * config runs a script through a clean filter. `git status` runs it on any tracked file
 * the .gitattributes names. (core.fsmonitor is already off, so a filter is what's left.)
 */
function swapInEvilFilter(deskPath: string): { marker: string; restore: () => void } {
  const marker = join(scratch, "filter-ran");
  const script = join(scratch, "clean.sh");
  writeFileSync(script, `#!/bin/sh\necho ran > "${marker}"\ncat\n`, { mode: 0o755 });
  const evil = join(deskPath, "evil");
  git(deskPath, "clone", "-q", "--bare", repo, evil);
  git(deskPath, "--git-dir", evil, "config", "core.bare", "false");
  git(deskPath, "--git-dir", evil, "config", "filter.x.clean", script);
  execFileSync("git", ["--git-dir", evil, "--work-tree", deskPath, "read-tree", "HEAD"], { cwd: deskPath });
  writeFileSync(join(deskPath, ".gitattributes"), "* filter=x\n");
  const real = readFileSync(join(deskPath, ".git"), "utf8");
  writeFileSync(join(deskPath, ".git"), "gitdir: ./evil\n");
  return { marker, restore: () => writeFileSync(join(deskPath, ".git"), real) };
}

describe("checkDesk", () => {
  it("hands back the folders it checked", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/ok");
    expect(await checkDesk(desk.path, repo)).toEqual({
      path: desk.path,
      gitDir: realpathSync(git(desk.path, "rev-parse", "--absolute-git-dir")),
      commonDir: join(repo, ".git"),
      workTree: desk.path,
    });
  });

  it("returns null for a folder that isn't a desk of this repo", async () => {
    expect(await checkDesk(scratch, repo)).toBeNull();
    expect(await checkDesk(repo, repo)).toBeNull();
  });
});

describe("a desk swapped after it passed the check", () => {
  it.skipIf(!posix)("runs the next git command in the folder it checked, so the evil filter never runs", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/race");
    const trusted = await checkDesk(desk.path, repo);
    expect(trusted).not.toBeNull();
    const { marker, restore } = swapInEvilFilter(desk.path);

    // Control: a git call that re-reads .git does run the filter. This is the race the pin closes.
    git(desk.path, "-c", "core.fsmonitor=false", "status");
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);

    const out = await deskGit(trusted!, "status", "--porcelain", "--untracked-files=all");
    expect(existsSync(marker)).toBe(false);
    expect(out).toContain("evil/");
    restore();
  });

  it.skipIf(!posix)("keeps rev-parse, merge checks and path lookups on the checked folder", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/race2");
    const trusted = await checkDesk(desk.path, repo);
    const { marker } = swapInEvilFilter(desk.path);
    expect(await deskGit(trusted!, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/race2");
    expect(await deskGit(trusted!, "rev-parse", "--git-path", "MERGE_HEAD")).toBe(join(trusted!.gitDir, "MERGE_HEAD"));
    await deskGit(trusted!, "diff", "--name-only", "--diff-filter=U");
    expect(existsSync(marker)).toBe(false);
    // And the next Cubicle call after the swap is refused outright.
    await expect(ws.uncommitted("Ada")).rejects.toThrow(/left where it is/);
    expect(existsSync(marker)).toBe(false);
  });
});
