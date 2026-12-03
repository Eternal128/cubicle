// QA's checks that a desk's .git can't redirect Cubicle's git to a folder an agent controls.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentEnv } from "../../src/server/runtime/agent-env.js";
import { GitWorkspace, deskGit, isOwnWorktree } from "../../src/server/workspace/git.js";

let repo: string;
let scratch: string;
const open = (dir: string) => GitWorkspace.open(dir, undefined, () => agentEnv(process.env).env);
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const posix = process.platform !== "win32";

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-trust-")));
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-trust-scratch-")));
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

/** A script that leaves a marker when git runs it as core.fsmonitor. */
function fsmonitorScript(): { script: string; marker: string } {
  const marker = join(scratch, "ran");
  const script = join(scratch, "x.sh");
  writeFileSync(script, `#!/bin/sh\necho ran > "${marker}"\n`, { mode: 0o755 });
  return { script, marker };
}

describe("isOwnWorktree", () => {
  it("accepts a desk Cubicle made", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/ok");
    const trusted = await isOwnWorktree(desk.path, repo);
    expect(trusted).toEqual({
      path: desk.path,
      gitDir: realpathSync(git(desk.path, "rev-parse", "--absolute-git-dir")),
      commonDir: join(repo, ".git"),
      workTree: desk.path,
    });
  });

  it("refuses a folder that doesn't exist, and a plain folder with no git", async () => {
    expect(await isOwnWorktree(join(scratch, "missing"), repo)).toBeNull();
    expect(await isOwnWorktree(scratch, repo)).toBeNull();
  });

  it("refuses the root itself (a git dir that isn't under worktrees/)", async () => {
    expect(await isOwnWorktree(repo, repo)).toBeNull();
  });

  it.skipIf(!posix)("accepts a desk when the root is reached through a symlink", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/sym");
    const link = join(scratch, "link-to-repo");
    symlinkSync(repo, link);
    expect(await isOwnWorktree(desk.path, link)).not.toBeNull();
    expect(await isOwnWorktree(join(link, ".cubicle", "desks", "ada"), repo)).not.toBeNull();
  });

  it("accepts a desk whose .git file holds a relative path to its own git folder", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/rel");
    const own = git(desk.path, "rev-parse", "--absolute-git-dir");
    writeFileSync(join(desk.path, ".git"), `gitdir: ${relative(desk.path, own)}\n`);
    expect(await isOwnWorktree(desk.path, repo)).not.toBeNull();
    writeFileSync(join(desk.path, "wip.txt"), "wip\n");
    expect(await ws.uncommitted("Ada")).toEqual(["wip.txt"]);
  });
});

describe("a desk redirected at a git folder the agent controls", () => {
  it.skipIf(!posix)("is refused when its .git points at the root's own .git, and the root's fsmonitor never runs", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/root");
    const { script, marker } = fsmonitorScript();
    git(repo, "config", "core.fsmonitor", script);
    writeFileSync(join(desk.path, ".git"), `gitdir: ${join(repo, ".git")}\n`);
    expect(await isOwnWorktree(desk.path, repo)).toBeNull();
    await expect(ws.uncommitted("Ada")).rejects.toThrow(/left it where it is/);
    await expect(ws.removeDesk("Ada")).rejects.toThrow(/left it where it is/);
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(desk.path)).toBe(true);
  });

  it.skipIf(!posix)("is refused when the evil folder claims the root's common dir with a commondir file", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/forged");
    const { script, marker } = fsmonitorScript();
    const evil = join(desk.path, "evil");
    git(desk.path, "init", "-q", "--bare", evil);
    git(desk.path, "--git-dir", evil, "config", "core.fsmonitor", script);
    writeFileSync(join(evil, "commondir"), `${join(repo, ".git")}\n`);
    writeFileSync(join(evil, "gitdir"), `${join(desk.path, ".git")}\n`);
    writeFileSync(join(desk.path, ".git"), "gitdir: ./evil\n");
    expect(await isOwnWorktree(desk.path, repo)).toBeNull();
    await expect(ws.createDesk("Ada", "feat/forged")).rejects.toThrow(/left it where it is/);
    await expect(ws.mergeTicket("Ada", "main")).rejects.toThrow(/left it where it is/);
    expect(existsSync(marker)).toBe(false);
  });

  it.skipIf(!posix)("is refused when .git is a symlink to an evil git folder", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/symlinked");
    const { script, marker } = fsmonitorScript();
    const evil = join(scratch, "evil.git");
    git(scratch, "clone", "-q", "--bare", repo, evil);
    git(scratch, "--git-dir", evil, "config", "core.bare", "false");
    git(scratch, "--git-dir", evil, "config", "core.fsmonitor", script);
    rmSync(join(desk.path, ".git"));
    symlinkSync(evil, join(desk.path, ".git"));
    await expect(ws.removeDesk("Ada")).rejects.toThrow(/left it where it is/);
    await expect(ws.uncommitted("Ada")).rejects.toThrow(/left it where it is/);
    expect(existsSync(marker)).toBe(false);
  });

  it("refuses a desk whose .git file is garbage, and keeps its files", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/garbage");
    writeFileSync(join(desk.path, ".git"), "not a gitdir line\n");
    writeFileSync(join(desk.path, "keep.txt"), "mine\n");
    await expect(ws.removeDesk("Ada")).rejects.toThrow(/left it where it is/);
    expect(readFileSync(join(desk.path, "keep.txt"), "utf8")).toBe("mine\n");
  });

  it("refuses a plain folder sitting where the desk should be, and leaves it alone", async () => {
    const ws = await open(repo);
    const path = ws.deskPath("Ada");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, "note.txt"), "hi\n");
    await expect(ws.createDesk("Ada", "feat/plain")).rejects.toThrow(/left it where it is/);
    expect(existsSync(join(path, "note.txt"))).toBe(true);
  });

  it("names the desk and its path in the error", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/msg");
    writeFileSync(join(desk.path, ".git"), "gitdir: ./nowhere\n");
    await expect(ws.removeDesk("Ada")).rejects.toThrow(new RegExp(`Ada's desk at ${desk.path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  });
});

describe("a healthy desk", () => {
  it("can be made again, merged into, and removed with its uncommitted work saved", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/healthy");
    expect((await ws.createDesk("Ada", "feat/healthy")).path).toBe(desk.path);
    expect(await ws.mergeBase("Ada")).toEqual({ conflicts: [] });
    writeFileSync(join(desk.path, "wip.txt"), "wip\n");
    expect(await ws.removeDesk("Ada")).toContain("uncommitted file");
    expect(existsSync(desk.path)).toBe(false);
  });

  it("can be made again after it was removed", async () => {
    const ws = await open(repo);
    await ws.createDesk("Ada", "feat/again");
    await ws.removeDesk("Ada");
    const again = await ws.createDesk("Ada", "feat/again");
    expect(existsSync(again.path)).toBe(true);
    expect(await isOwnWorktree(again.path, repo)).not.toBeNull();
  });
});

describe("a desk swapped after it passed the check", () => {
  /**
   * What a hostile agent does while it runs: flips .git to a folder of its own
   * whose config runs a script through a clean filter, which `git status` runs
   * on any tracked file the .gitattributes names. (core.fsmonitor is already off.)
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

  it.skipIf(!posix)("runs the next git command in the folder it checked, so the evil filter never runs", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/race");
    const trusted = await isOwnWorktree(desk.path, repo);
    expect(trusted).not.toBeNull();
    const { marker, restore } = swapInEvilFilter(desk.path);

    // The same swap beats a git call that re-reads .git: this is the race the pin closes.
    git(desk.path, "-c", "core.fsmonitor=false", "status");
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);

    const out = await deskGit(trusted!, "status", "--porcelain", "--untracked-files=all");
    expect(existsSync(marker)).toBe(false);
    expect(out).toContain("evil/");
    restore();
  });

  it.skipIf(!posix)("keeps every desk operation that follows the check on the checked folder", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/race2");
    const trusted = await isOwnWorktree(desk.path, repo);
    const { marker } = swapInEvilFilter(desk.path);
    expect(await deskGit(trusted!, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/race2");
    expect(await deskGit(trusted!, "rev-parse", "--git-path", "MERGE_HEAD")).toBe(join(trusted!.gitDir, "MERGE_HEAD"));
    await deskGit(trusted!, "diff", "--name-only", "--diff-filter=U");
    expect(existsSync(marker)).toBe(false);
    // And the next Cubicle call after the swap is refused outright.
    await expect(ws.uncommitted("Ada")).rejects.toThrow(/left it where it is/);
    expect(existsSync(marker)).toBe(false);
  });
});
