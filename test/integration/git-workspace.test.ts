// The real git adapter against a throwaway repo on disk.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { type AddressInfo, createServer as createTcpServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removedTests } from "../../src/server/core/spec.js";
import { agentEnv } from "../../src/server/runtime/agent-env.js";
import { repoPrivatePaths } from "../../src/server/runtime/claude-code.js";
import { gitWriteDirs } from "../../src/server/runtime/codex.js";
import { GitWorkspace, NO_HOOKS, githubRepoPath } from "../../src/server/workspace/git.js";

let repo: string;
/** Opens the workspace the way the app does: commands in a desk get agents' environment. */
const open = (dir: string) => GitWorkspace.open(dir, undefined, () => agentEnv(process.env).env);
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-git-"))); // macOS: /var → /private/var
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "test@example.com");
  git(repo, "config", "user.name", "Test");
  git(repo, "config", "core.hooksPath", "/dev/null");
  writeFileSync(join(repo, "README.md"), "# test\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

/**
 * What a hostile agent does: replaces the desk's .git file with `gitdir: ./evil`,
 * a git folder of its own whose config runs a script on `git status`.
 */
function plantEvilGitDir(desk: string): { marker: string } {
  const marker = join(repo, "fsmonitor-ran");
  const script = join(repo, "x.sh");
  writeFileSync(script, `#!/bin/sh\necho ran > "${marker}"\n`, { mode: 0o755 });
  const evil = join(desk, "evil");
  git(desk, "clone", "-q", "--bare", repo, evil);
  git(desk, "--git-dir", evil, "config", "core.bare", "false");
  git(desk, "--git-dir", evil, "config", "core.fsmonitor", script);
  execFileSync("git", ["--git-dir", evil, "--work-tree", desk, "read-tree", "HEAD"], { cwd: desk });
  writeFileSync(join(desk, ".git"), "gitdir: ./evil\n");
  return { marker };
}

// The owner can run Cubicle on a worktree of their repo, where .git is a file.
describe("GitWorkspace on a git worktree", () => {
  let parent: string;
  let tree: string;
  const excludeFile = () => join(repo, ".git", "info", "exclude"); // the common git dir's
  const hidden = () => readFileSync(excludeFile(), "utf8").split("\n").filter((line) => line === ".cubicle/");

  beforeEach(() => {
    parent = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-tree-")));
    tree = join(parent, "tree");
    git(repo, "worktree", "add", "-q", "-b", "feat/side", tree);
  });

  afterEach(() => rmSync(parent, { recursive: true, force: true }));

  it("opens, and hides .cubicle/ in the common git dir without touching either checkout", async () => {
    const ws = await open(tree);
    expect(ws.root).toBe(tree);
    expect(hidden()).toHaveLength(1);
    mkdirSync(join(tree, ".cubicle"));
    writeFileSync(join(tree, ".cubicle", "state.json"), "{}");
    expect(git(tree, "status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(git(repo, "status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(existsSync(join(repo, ".cubicle"))).toBe(false);
    expect(existsSync(join(tree, ".gitignore"))).toBe(false);
  });

  it("makes a desk on its branch, with the common objects folder writable for Codex", async () => {
    const ws = await open(tree);
    const desk = await ws.createDesk("Ada", "feat/add-toggle");
    expect(desk.path).toBe(join(tree, ".cubicle", "desks", "ada"));
    expect(git(desk.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/add-toggle");
    expect(git(tree, "status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(gitWriteDirs(desk.path)).toEqual(
      expect.arrayContaining([join(repo, ".git", "worktrees", "ada"), join(repo, ".git", "objects"), join(repo, ".git", "refs", "heads", "feat")]),
    );
  });

  it("makes info/exclude when it's missing", async () => {
    rmSync(join(repo, ".git", "info"), { recursive: true, force: true });
    await open(tree);
    expect(readFileSync(excludeFile(), "utf8")).toBe(".cubicle/\n");
  });

  it("keeps the last line whole when the file has no trailing newline", async () => {
    mkdirSync(join(repo, ".git", "info"), { recursive: true });
    writeFileSync(excludeFile(), "*.log");
    await open(tree);
    expect(readFileSync(excludeFile(), "utf8")).toBe("*.log\n.cubicle/\n");
  });

  it("adds .cubicle/ only once, however often the repo and the worktree are opened", async () => {
    await open(repo); // git prints a relative path here
    await open(tree);
    await open(tree);
    expect(hidden()).toHaveLength(1);
  });
});

describe("GitWorkspace", () => {
  it("refuses a folder that isn't a repo", async () => {
    const plain = mkdtempSync(join(tmpdir(), "cubicle-plain-"));
    await expect(open(plain)).rejects.toThrow(/not inside a git repository/);
    rmSync(plain, { recursive: true, force: true });
  });

  it("hides .cubicle from git status", async () => {
    await open(repo);
    expect(readFileSync(join(repo, ".git", "info", "exclude"), "utf8")).toContain(".cubicle/");
  });

  it("gives a worker its own worktree and branch, and never touches the main checkout", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/add-toggle");
    expect(desk.path).toBe(join(repo, ".cubicle", "desks", "ada"));
    expect(git(desk.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/add-toggle");
    expect(git(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");

    writeFileSync(join(desk.path, "toggle.ts"), "export const on = true;\n");
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Add toggle");
    expect(await ws.branchCommits("feat/add-toggle")).toEqual(["Add toggle"]);
    expect(existsSync(join(repo, "toggle.ts"))).toBe(false);
    expect(git(repo, "status", "--porcelain")).toBe("");
  });

  it("reuses a desk on the same branch and switches it for a new one", async () => {
    const ws = await open(repo);
    await ws.createDesk("Ada", "feat/one");
    await ws.createDesk("Ada", "feat/one");
    const desk = await ws.createDesk("Ada", "feat/two");
    expect(git(desk.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/two");
    expect(git(repo, "branch", "--list", "feat/one")).toContain("feat/one");
  });

  it("removes a desk but keeps the branch", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/keep-me");
    await ws.removeDesk("Ada");
    expect(existsSync(desk.path)).toBe(false);
    expect(git(repo, "branch", "--list", "feat/keep-me")).toContain("feat/keep-me");
  });

  it("has no issues to offer when the repo isn't on GitHub", async () => {
    const ws = await GitWorkspace.open(repo);
    expect(await ws.listIssues()).toBeNull();
    expect(await ws.issue(1)).toBeNull();
  });

  it("saves uncommitted work, new files included, before clearing a desk", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/half-done");
    writeFileSync(join(desk.path, "README.md"), "# test\nhalf an edit\n");
    writeFileSync(join(desk.path, "new-file.ts"), "export const wip = 1;\n");

    const moved = await ws.createDesk("Ada", "feat/next-thing");
    expect(moved.saved).toContain("Ada left 2 uncommitted files on feat/half-done");
    expect(moved.saved).toContain("git stash list");
    expect(git(repo, "stash", "list")).toContain("Cubicle: Ada's uncommitted work on feat/half-done");

    // The work comes back on its branch, both files.
    git(repo, "switch", "-q", "feat/half-done");
    git(repo, "stash", "pop", "-q");
    expect(readFileSync(join(repo, "README.md"), "utf8")).toContain("half an edit");
    expect(readFileSync(join(repo, "new-file.ts"), "utf8")).toContain("wip");
  });

  it("keeps commits made on a detached HEAD, and names ignored files it couldn't save", async () => {
    writeFileSync(join(repo, ".gitignore"), ".env\nnode_modules/\n");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "ignore");
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/detached");
    git(desk.path, "checkout", "-q", "--detach");
    writeFileSync(join(desk.path, "lost.ts"), "export {};\n");
    git(desk.path, "add", ".");
    git(desk.path, "-c", "user.email=t@e", "-c", "user.name=T", "commit", "-q", "-m", "On a detached HEAD");
    const head = git(desk.path, "rev-parse", "HEAD");
    writeFileSync(join(desk.path, ".env"), "SECRET=1\n");
    mkdirSync(join(desk.path, "node_modules"));
    writeFileSync(join(desk.path, "node_modules", "x.js"), "\n");
    const saved = await ws.removeDesk("Ada");
    const ref = /refs\/cubicle\/saved\/ada-\d+/.exec(saved ?? "")?.[0];
    expect(ref).toBeDefined();
    expect(git(repo, "rev-parse", ref!)).toBe(head);
    expect(saved).toContain("Not saved, because git ignores them: .env");
    expect(saved).not.toContain("node_modules");
  });

  it("leaves a desk that's in the middle of a rebase, and won't move it to another branch", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/rebasing");
    writeFileSync(join(desk.path, "README.md"), "# from the branch\n");
    git(desk.path, "-c", "user.email=t@e", "-c", "user.name=T", "commit", "-q", "-am", "Branch change");
    writeFileSync(join(repo, "README.md"), "# from main\n");
    git(repo, "commit", "-q", "-am", "Main change");
    expect(() => git(desk.path, "-c", "user.email=t@e", "-c", "user.name=T", "rebase", "main")).toThrow(); // conflict
    expect((await ws.createDesk("Ada", "feat/rebasing")).path).toBe(desk.path); // the agent can finish it
    expect(existsSync(join(desk.path, "README.md"))).toBe(true);
    await expect(ws.createDesk("Ada", "feat/elsewhere")).rejects.toThrow(/middle of a merge or rebase on feat\/rebasing/);
  });

  it("still says the work was saved when switching the desk then fails", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/first");
    writeFileSync(join(desk.path, "README.md"), "# half done\n");
    // main is checked out in the repo itself, so a desk can't take it.
    await expect(ws.createDesk("Ada", "main")).rejects.toThrow(/Before that: Ada left 1 uncommitted file on feat\/first/);
    expect(git(repo, "stash", "list")).toContain("Cubicle: Ada's uncommitted work on feat/first");
  });

  it("says nothing when a desk being cleared has no uncommitted work", async () => {
    const ws = await open(repo);
    await ws.createDesk("Ada", "feat/clean");
    expect(await ws.removeDesk("Ada")).toBeNull();
    expect((await ws.createDesk("Ada", "feat/other")).saved).toBeUndefined();
    expect(git(repo, "stash", "list")).toBe("");
  });

  it("keeps the desk, and the work, when it can't be saved", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/stuck");
    writeFileSync(join(desk.path, "README.md"), "# test\nunsaved\n");
    writeFileSync(join(repo, ".git", "refs", "stash.lock"), ""); // another git command holds the stash: saving fails
    await expect(ws.removeDesk("Ada")).rejects.toThrow(/couldn't be saved, so it was left as it is/);
    expect(readFileSync(join(desk.path, "README.md"), "utf8")).toContain("unsaved");
    await expect(ws.createDesk("Ada", "feat/elsewhere")).rejects.toThrow(/couldn't be saved/);
    expect(git(desk.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/stuck");
  });

  describe("a half-removed desk folder", () => {
    const stale = (name = "ada") => join(repo, ".cubicle", "desks", `.stale-${name}-1000`);
    const openAt = (dir: string) => GitWorkspace.open(dir, undefined, () => agentEnv(process.env).env, () => 1000);

    it("is moved aside with its files, and createDesk then works on the branch", async () => {
      const ws = await openAt(repo);
      const desk = await ws.createDesk("Ada", "feat/wedged");
      writeFileSync(join(desk.path, "notes.txt"), "keep me\n");
      rmSync(join(repo, ".git", "worktrees"), { recursive: true, force: true }); // the worktree is pruned; the folder stays
      expect(() => git(desk.path, "rev-parse", "HEAD")).toThrow();

      const again = await ws.createDesk("Ada", "feat/wedged");
      expect(again.saved).toContain(stale());
      expect(readFileSync(join(stale(), "notes.txt"), "utf8")).toBe("keep me\n");
      expect(git(again.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/wedged");
      expect(existsSync(join(again.path, "notes.txt"))).toBe(false);
    });

    it("works for an empty folder and for one with no .git file", async () => {
      const ws = await openAt(repo);
      const path = ws.deskPath("Ada");
      mkdirSync(path, { recursive: true });
      expect((await ws.createDesk("Ada", "feat/empty")).saved).toContain(stale());
      await ws.removeDesk("Ada");
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, "loose.txt"), "x");
      const desk = await ws.createDesk("Ada", "feat/no-git");
      expect(desk.saved).toContain(`${stale()}-2`); // the same name is taken: a counter keeps it apart
      expect(readFileSync(join(`${stale()}-2`, "loose.txt"), "utf8")).toBe("x");
      expect(git(repo, "stash", "list")).toBe(""); // the main checkout was never touched
      expect(git(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    });

    it("recovers on the next createDesk when removeDesk failed partway", async () => {
      const ws = await openAt(repo);
      const desk = await ws.createDesk("Ada", "feat/partial");
      rmSync(join(repo, ".git", "worktrees"), { recursive: true, force: true });
      const saved = await ws.removeDesk("Ada");
      expect(saved).toContain(stale());
      expect((await ws.createDesk("Ada", "feat/partial")).saved).toBeUndefined();
      expect(git(desk.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/partial");
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("says which folder it couldn't move", async () => {
      const ws = await openAt(repo);
      const desk = await ws.createDesk("Ada", "feat/locked");
      rmSync(join(repo, ".git", "worktrees"), { recursive: true, force: true });
      const desks = join(repo, ".cubicle", "desks");
      chmodSync(desks, 0o555);
      try {
        await expect(ws.createDesk("Ada", "feat/locked")).rejects.toThrow(new RegExp(`${desk.path}.*couldn't be moved aside`));
      } finally {
        chmodSync(desks, 0o755);
      }
      expect(existsSync(desk.path)).toBe(true);
    });
  });

  it("keeps the desk when git can't say what's uncommitted in it", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/unreadable");
    writeFileSync(join(desk.path, "work.js"), "hours of work\n");
    git(repo, "config", "status.showUntrackedFiles", "nonsense"); // git status now fails; other commands don't read it
    await expect(ws.removeDesk("Ada")).rejects.toThrow(/^Cubicle couldn't tell whether Ada's desk has uncommitted work, so it was left as it is/);
    expect(readFileSync(join(desk.path, "work.js"), "utf8")).toBe("hours of work\n");
  });

  it.skipIf(process.platform === "win32")("doesn't let QA's sandboxed test command read the repo's private files", async () => {
    // Out of the temp folder: the Linux sandbox empties /tmp, which would hide these files whatever the rules say.
    const moved = mkdtempSync(join(process.cwd(), "node_modules", ".cubicle-git-"));
    cpSync(repo, moved, { recursive: true });
    rmSync(repo, { recursive: true, force: true });
    repo = moved;
    const ws = await GitWorkspace.open(repo, undefined, () => agentEnv(process.env).env, Date.now, { privatePaths: (root) => repoPrivatePaths(root, [".env"]) });
    await ws.createDesk("Margaret", "feat/qa-private");
    writeFileSync(join(repo, ".env"), "ENV-SECRET\n"); // written after Cubicle opened
    writeFileSync(join(repo, ".cubicle", "secrets.json"), "TOOL-SECRET\n");
    mkdirSync(join(repo, ".cubicle", "runs"));
    writeFileSync(join(repo, ".cubicle", "runs", "mcp.json"), "RUN-SECRET\n");
    const run = await ws.runInDesk("Margaret", "cat ../../../.env ../../secrets.json ../../runs/mcp.json 2>/dev/null; cat ../../../README.md", 30_000, { sandbox: true });
    if (!run.noSandbox) expect(run).toEqual({ exitCode: 0, output: "# test" }); // the rest of the repo stays readable
  }, 30_000);

  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  /** Starts a process that ignores SIGTERM and writes its pid to `pid` once it does. */
  const stubborn = `node -e "process.on('SIGTERM', () => {}); require('fs').writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000)" > /dev/null 2>&1`;

  it.skipIf(process.platform === "win32")("kills what a test run leaves behind, even if it ignores being asked", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Margaret", "feat/qa-stubborn");
    const run = await ws.runInDesk("Margaret", `${stubborn} & until [ -s pid ]; do :; done; echo done`, 30_000);
    expect(run).toEqual({ exitCode: 0, output: "done" });
    const pid = Number(readFileSync(join(desk.path, "pid"), "utf8"));
    await vi.waitFor(() => expect(alive(pid)).toBe(false), 5_000);
  }, 30_000);

  it.skipIf(process.platform === "win32")("ends a test run when Cubicle closes, without calling it a result", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Margaret", "feat/qa-closing");
    let settled = false;
    void ws.runInDesk("Margaret", stubborn, 30_000).then(() => (settled = true));
    await vi.waitFor(() => expect(readFileSync(join(desk.path, "pid"), "utf8")).not.toBe(""), 10_000);
    const pid = Number(readFileSync(join(desk.path, "pid"), "utf8"));
    ws.close();
    await vi.waitFor(() => expect(alive(pid)).toBe(false), 5_000);
    expect(settled).toBe(false);
  }, 30_000);

  it("lists only tracked changes when asked to leave untracked files out", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/tracked");
    writeFileSync(join(desk.path, "README.md"), "changed\n");
    mkdirSync(join(desk.path, "coverage"));
    writeFileSync(join(desk.path, "coverage", "lcov.info"), "x\n");
    expect(await ws.uncommitted("Ada")).toEqual(["README.md", "coverage/lcov.info"]);
    expect(await ws.uncommitted("Ada", { untracked: false })).toEqual(["README.md"]);
  });

  it("frees a desk's branch for another desk, keeping its files and uncommitted changes", async () => {
    const ws = await open(repo);
    const qa = await ws.createDesk("Margaret", "feat/shared");
    writeFileSync(join(qa.path, "wip.txt"), "not committed\n");
    await expect(ws.createDesk("Ada", "feat/shared")).rejects.toThrow(/already/);
    await ws.freeBranch("Margaret");
    const ada = await ws.createDesk("Ada", "feat/shared");
    expect(git(ada.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/shared");
    expect(git(qa.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("HEAD"); // detached, same commit
    expect(git(qa.path, "rev-parse", "HEAD")).toBe(git(ada.path, "rev-parse", "HEAD"));
    expect(readFileSync(join(qa.path, "wip.txt"), "utf8")).toBe("not committed\n");
    await ws.freeBranch("Nobody"); // no desk: nothing to do
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("says so when a desk can't be removed, instead of carrying on", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/stuck");
    mkdirSync(join(desk.path, "locked"));
    writeFileSync(join(desk.path, "locked", "f.txt"), "x\n");
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "locked");
    chmodSync(join(desk.path, "locked"), 0o555); // its file can't be deleted, so the desk can't go
    // Which files git deletes before it stops depends on the file system's order. If its .git
    // went first, the half-removed folder is moved aside and you're told where; if not, it throws.
    // Either way it's said, never swallowed.
    const outcome = await ws.removeDesk("Ada").then(
      (saved) => ({ saved }),
      (error: Error) => ({ error: error.message }),
    );
    const where = "saved" in outcome ? /moved it to (\S+) instead/.exec(outcome.saved ?? "")?.[1] : undefined;
    chmodSync(join(where ?? desk.path, "locked"), 0o755);
    if ("error" in outcome) expect(outcome.error).toMatch(new RegExp(`Couldn't remove Ada's desk at ${desk.path}`));
    else expect(where).toBeDefined();
  });

  it("doesn't run the branch's git hooks when it sets up a desk (they could be agent-written)", async () => {
    mkdirSync(join(repo, "hooks"));
    writeFileSync(join(repo, "hooks", "post-checkout"), `#!/bin/sh\necho ran > "${join(repo, "hook-ran")}"\n`, { mode: 0o755 });
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "hooks");
    git(repo, "config", "core.hooksPath", "hooks");
    const ws = await open(repo);
    await ws.createDesk("Ada", "feat/hooked");
    expect(existsSync(join(repo, "hook-ran"))).toBe(false);
  });
  it.skipIf(process.platform === "win32")("won't run an agent's code through a desk whose .git points at a git folder it controls", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/evil");
    const { marker } = plantEvilGitDir(desk.path);
    // The harness is real: plain git runs the script, so only Cubicle's care stops it.
    git(desk.path, "status");
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);

    await expect(ws.createDesk("Ada", "feat/evil")).rejects.toThrow(/isn't a git worktree of this repo.*left where it is/);
    await expect(ws.createDesk("Ada", "feat/other")).rejects.toThrow(/left where it is/);
    await expect(ws.removeDesk("Ada")).rejects.toThrow(/left where it is/);
    await expect(ws.uncommitted("Ada")).rejects.toThrow(/left where it is/);
    await expect(ws.mergeBase("Ada")).rejects.toThrow(/left where it is/);
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(desk.path)).toBe(true); // the folder stays where it is
  });

  it.skipIf(process.platform === "win32")("refuses a relative gitdir that reaches another repo's worktree folder", async () => {
    const other = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-other-")));
    try {
      git(other, "init", "-q", "-b", "main");
      git(other, "config", "user.email", "test@example.com");
      git(other, "config", "user.name", "Test");
      writeFileSync(join(other, "a.txt"), "a\n");
      git(other, "add", ".");
      git(other, "commit", "-q", "-m", "init");
      git(other, "worktree", "add", "-q", join(other, "wt"), "-b", "side");
      const ws = await open(repo);
      const desk = await ws.createDesk("Ada", "feat/mismatch");
      const otherGit = join(other, ".git", "worktrees", "wt");
      writeFileSync(join(desk.path, ".git"), `gitdir: ${otherGit}\n`);
      await expect(ws.removeDesk("Ada")).rejects.toThrow(/left where it is/);
      await expect(ws.createDesk("Ada", "feat/mismatch")).rejects.toThrow(/left where it is/);
      // A relative path to the same place is refused too.
      const rel = relative(desk.path, otherGit);
      writeFileSync(join(desk.path, ".git"), `gitdir: ${rel}\n`);
      await expect(ws.createDesk("Ada", "feat/mismatch")).rejects.toThrow(/left where it is/);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("refuses a desk that points at another desk's git folder in the same repo", async () => {
    const ws = await open(repo);
    const ada = await ws.createDesk("Ada", "feat/ada");
    const linus = await ws.createDesk("Linus", "feat/linus");
    writeFileSync(join(linus.path, ".git"), readFileSync(join(ada.path, ".git"), "utf8"));
    await expect(ws.uncommitted("Linus")).rejects.toThrow(/left where it is/);
  });

  it("moves a desk with no .git at all aside, keeping its files, and runs no git there", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/broken");
    writeFileSync(join(desk.path, "keep.txt"), "mine\n");
    rmSync(join(desk.path, ".git"));
    const again = await ws.createDesk("Ada", "feat/broken");
    const moved = /moved it to (\S+) instead/.exec(again.saved ?? "")?.[1];
    expect(moved).toBeDefined();
    expect(readFileSync(join(moved!, "keep.txt"), "utf8")).toBe("mine\n");
    expect(git(repo, "stash", "list")).toBe(""); // the main checkout above it was never touched
  });

  it.skipIf(process.platform === "win32")("overrides core.fsmonitor in the desk's own per-worktree config", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/wtconfig");
    const marker = join(repo, "fsmonitor-ran");
    const script = join(repo, "fsmonitor.sh");
    writeFileSync(script, `#!/bin/sh\necho ran > "${marker}"\n`, { mode: 0o755 });
    git(repo, "config", "extensions.worktreeConfig", "true");
    const gitDir = git(desk.path, "rev-parse", "--absolute-git-dir");
    writeFileSync(join(gitDir, "config.worktree"), `[core]\n\tfsmonitor = ${script}\n`);
    git(desk.path, "-c", "core.fsmonitor=false", "status"); // sets up an index without running it
    writeFileSync(join(desk.path, "wip.txt"), "wip\n");
    expect(await ws.uncommitted("Ada")).toEqual(["wip.txt"]);
    expect(await ws.removeDesk("Ada")).toContain("uncommitted file");
    expect(existsSync(marker)).toBe(false);
  });

  it("still works when Cubicle's own root is a git worktree", async () => {
    const linked = join(realpathSync(mkdtempSync(join(tmpdir(), "cubicle-linked-"))), "root");
    try {
      git(repo, "worktree", "add", "-q", linked, "-b", "side/root");
      const ws = await open(linked);
      const desk = await ws.createDesk("Ada", "feat/from-linked");
      writeFileSync(join(desk.path, "wip.txt"), "wip\n");
      expect(await ws.uncommitted("Ada")).toEqual(["wip.txt"]);
      expect((await ws.createDesk("Ada", "feat/from-linked")).path).toBe(desk.path);
      expect(await ws.removeDesk("Ada")).toContain("uncommitted file");
      expect(existsSync(desk.path)).toBe(false);
    } finally {
      rmSync(join(linked, ".."), { recursive: true, force: true });
    }
  });

  it("turns off hooks and fsmonitor for git calls in a desk", () => {
    expect(NO_HOOKS).toContain("core.fsmonitor=false");
    expect(NO_HOOKS.join(" ")).toContain("core.hooksPath=");
  });

  it("lists a desk's uncommitted files, new ones included", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Margaret", "feat/qa");
    expect(await ws.uncommitted("Margaret")).toEqual([]);
    writeFileSync(join(desk.path, "README.md"), "# changed\n");
    writeFileSync(join(desk.path, "edge.test.ts"), "test\n");
    expect((await ws.uncommitted("Margaret")).sort()).toEqual(["README.md", "edge.test.ts"]);
  });

  it.skipIf(process.platform === "win32")("ends a test run that leaves a process behind, and one that runs too long", async () => {
    const ws = await open(repo);
    await ws.createDesk("Margaret", "feat/qa-run");
    // The shell exits at once, but sleep keeps its output open: this used to wait the full 30 s.
    const t0 = Date.now();
    const left = await ws.runInDesk("Margaret", "sleep 30 & echo started", 60_000);
    expect(left).toMatchObject({ exitCode: 0 });
    expect(left.output).toContain("started");
    expect(Date.now() - t0).toBeLessThan(10_000);
    const long = await ws.runInDesk("Margaret", "sleep 30", 300);
    expect(long.output).toContain("Stopped after");
    expect(Date.now() - t0).toBeLessThan(20_000);
  }, 30_000);

  it.skipIf(process.platform === "win32")("doesn't hand your shell's secrets to QA's test command (it runs agent-written code)", async () => {
    process.env.CUBICLE_TEST_API_TOKEN = "hunter2";
    try {
      const ws = await open(repo);
      await ws.createDesk("Margaret", "feat/qa-env");
      const run = await ws.runInDesk("Margaret", 'echo "[$CUBICLE_TEST_API_TOKEN] CI=$CI"; command -v git > /dev/null && echo "git on PATH"', 30_000);
      expect(run).toEqual({ exitCode: 0, output: "[] CI=1\ngit on PATH" }); // no secret, but PATH is there
    } finally {
      delete process.env.CUBICLE_TEST_API_TOKEN;
    }
  });

  // QA's tests are agent-written code. With the sandbox on, they write only in the desk and a temp folder of
  // their own, and reach no network, not even this machine's loopback (where Cubicle's API listens).
  it.skipIf(process.platform === "win32")("runs QA's test command sandboxed: no writes outside the desk, no network", async () => {
    const server = createServer((_req, res) => res.end("reached"));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const port = (server.address() as AddressInfo).port;
    try {
      const ws = await open(repo);
      const desk = await ws.createDesk("Margaret", "feat/qa-sandbox");
      const outside = join(repo, "escaped.txt"); // your checkout, next to the desk
      const command = [
        "echo in > inside.txt",
        `(echo out > '${outside}') 2>/dev/null`,
        '(echo t > "$TMPDIR/t") && echo "temp ok"',
        `node -e "fetch('http://127.0.0.1:${port}').then((r) => r.text()).then(console.log, () => console.log('no network'))"`,
      ].join("; ");
      const run = await ws.runInDesk("Margaret", command, 30_000, { sandbox: true });
      if (run.noSandbox) {
        // Only where no sandbox starts (Linux without a working bubblewrap, or already inside a sandbox): it runs nothing, and says why.
        expect(run.noSandbox).toMatch(/bubblewrap|sandbox didn't start/s);
        expect(existsSync(join(desk.path, "inside.txt"))).toBe(false);
      } else {
        expect(run.output).toContain("temp ok");
        expect(run.output).toContain("no network");
        expect(run.output).not.toContain("reached");
        expect(existsSync(join(desk.path, "inside.txt"))).toBe(true);
      }
      expect(existsSync(outside)).toBe(false);
    } finally {
      server.close();
    }
  }, 30_000);

  it.skipIf(process.platform === "win32")("doesn't let QA's sandboxed test command read your key folders", async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-home-")));
    mkdirSync(join(home, ".ssh"));
    writeFileSync(join(home, ".ssh", "id_test"), "PRIVATE-KEY-TEXT\n");
    const realHome = process.env.HOME;
    process.env.HOME = home; // os.homedir() reads it, so the sandbox hides this home's key folders
    try {
      const ws = await open(repo);
      await ws.createDesk("Margaret", "feat/qa-keys");
      const run = await ws.runInDesk("Margaret", `cat '${join(home, ".ssh", "id_test")}' 2>/dev/null; echo done`, 30_000, { sandbox: true });
      if (!run.noSandbox) expect(run).toEqual({ exitCode: 0, output: "done" }); // where none starts, nothing ran
    } finally {
      process.env.HOME = realHome;
      rmSync(home, { recursive: true, force: true });
    }
  }, 30_000);

  it("leaves the branch for local review when there's no remote", async () => {
    const ws = await open(repo);
    expect(await ws.openPullRequest("feat/x", "t", "b")).toBeNull();
  });

  it("pushes exactly the commit it's given, not a later one on the branch", async () => {
    const remote = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-remote-")));
    try {
      git(remote, "init", "-q", "--bare");
      git(repo, "remote", "add", "origin", remote);
      const ws = await open(repo);
      const desk = await ws.createDesk("Margaret", "feat/qa-tip");
      writeFileSync(join(desk.path, "a.test.ts"), "test('a', () => {});\n");
      git(desk.path, "add", ".");
      git(desk.path, "commit", "-q", "-m", "Add a test");
      const checked = await ws.branchHead("feat/qa-tip");
      writeFileSync(join(desk.path, ".env"), "KEY=live\n"); // committed after the checks
      git(desk.path, "add", "-f", ".");
      git(desk.path, "commit", "-q", "-m", "Add env");
      // The push is what's tested; a signed-in gh may then try to open a PR against this local remote.
      await ws.openPullRequest("feat/qa-tip", "t", "b", checked).catch(() => null);
      expect(git(remote, "rev-parse", "refs/heads/feat/qa-tip")).toBe(checked);
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });
});

describe("GitWorkspace: a branch updated from origin's main", () => {
  it("counts only the builder's own work after main is merged in, though your local main is older", async () => {
    const remote = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-remote-")));
    const other = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-other-")));
    try {
      writeFileSync(join(repo, "old.test.js"), "test('old', () => {});\n");
      git(repo, "add", ".");
      git(repo, "commit", "-q", "-m", "Add old test");
      git(remote, "init", "-q", "--bare");
      git(repo, "remote", "add", "origin", remote);
      git(repo, "push", "-q", "origin", "main");
      const ws = await open(repo);
      const desk = await ws.createDesk("Ada", "feat/reminders");
      writeFileSync(join(desk.path, "due.js"), "export const due = 1;\n");
      git(desk.path, "add", ".");
      git(desk.path, "commit", "-q", "-m", "Add due date");

      // Someone else merges a PR on GitHub: it deletes a test and has an AI co-author line.
      // By name: a bare remote's HEAD follows git's default branch, which is master on CI.
      git(other, "clone", "-q", "-b", "main", remote, ".");
      git(other, "config", "user.email", "o@example.com");
      git(other, "config", "user.name", "Other");
      git(other, "rm", "-q", "old.test.js");
      git(other, "commit", "-q", "-m", "Remove old test\n\nCo-Authored-By: Claude <noreply@anthropic.com>");
      git(other, "push", "-q", "origin", "main");

      expect(await ws.mergeBase("Ada")).toEqual({ conflicts: [] });
      expect(await ws.changedFiles("feat/reminders")).toEqual([expect.objectContaining({ path: "due.js" })]);
      expect((await ws.branchCommits("feat/reminders")).join("\n")).not.toMatch(/Co-Authored-By/);
    } finally {
      rmSync(remote, { recursive: true, force: true });
      rmSync(other, { recursive: true, force: true });
    }
  });
});

describe("GitWorkspace: what a branch changes", () => {
  it("lists changes against the base branch, with renames, and reads repo files safely", async () => {
    mkdirSync(join(repo, "tests"), { recursive: true });
    writeFileSync(join(repo, "tests", "cart.test.ts"), "test('cart', () => { expect(1).toBe(1); });\n".repeat(5));
    writeFileSync(join(repo, "tests", "old.test.ts"), "test('old', () => {});\n");
    writeFileSync(join(repo, "AGENTS.md"), "Never commit to main directly.\n");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "tests");
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/move-tests");
    mkdirSync(join(desk.path, "src"), { recursive: true });
    git(desk.path, "mv", "tests/cart.test.ts", "src/cart-check.ts");
    git(desk.path, "rm", "-q", "tests/old.test.ts");
    writeFileSync(join(desk.path, "src", "new.ts"), "export {};\n");
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Move tests");

    const changes = await ws.changedFiles("feat/move-tests");
    expect(changes).toContainEqual(expect.objectContaining({ from: "tests/cart.test.ts", path: "src/cart-check.ts" }));
    expect(changes).toContainEqual({ status: "D", path: "tests/old.test.ts" });
    expect(changes).toContainEqual({ status: "A", path: "src/new.ts" });

    expect(await ws.repoFile("AGENTS.md")).toBe("Never commit to main directly.\n");
    expect(await ws.repoFile("../etc/passwd")).toBeNull();
    expect(await ws.fileExists("tests/cart.test.ts")).toBe(true); // still on the base branch
    expect(await ws.fileExists("src/new.ts")).toBe(false); // only on the task's branch
    expect(await ws.fileExists("/etc/passwd")).toBe(false);
  });
});

describe("GitWorkspace: a remote that never answers", () => {
  it("gives up on a fetch and a push, and says so", async () => {
    const sockets: Socket[] = [];
    const silent = createTcpServer((socket) => sockets.push(socket)); // takes the connection, says nothing
    await new Promise<void>((done) => silent.listen(0, "127.0.0.1", done));
    try {
      git(repo, "remote", "add", "origin", `git://127.0.0.1:${(silent.address() as AddressInfo).port}/shop.git`);
      const ws = await GitWorkspace.open(repo, undefined, () => agentEnv(process.env).env, Date.now, { limits: { fetchMs: 1_000, startMs: 20_000, pushMs: 1_000 } });
      await ws.createDesk("Ada", "feat/offline"); // the fetch here is a bonus: the desk is made without it
      await expect(ws.mergeBase("Ada")).rejects.toThrow(/no answer after 1 seconds\. Check the network/);
      await expect(ws.openPullRequest("feat/offline", "T", "B")).rejects.toThrow(/^git push failed: no answer/);
    } finally {
      sockets.forEach((s) => s.destroy());
      silent.close();
    }
  }, 10_000);
});

describe("GitWorkspace: file names git would put in quotes", () => {
  it("gives them as they are, so the checks on paths see a removed test", async () => {
    const name = 'tests/préç "x".test.ts';
    mkdirSync(join(repo, "tests"), { recursive: true });
    writeFileSync(join(repo, name), "test('a', () => {});\n");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "tests");
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/names");
    const start = await ws.branchHead("feat/names");
    git(desk.path, "rm", "-q", name);
    git(desk.path, "commit", "-q", "-m", "Remove it");

    const changes = await ws.changedFiles("feat/names");
    expect(changes.map((c) => ({ ...c, path: c.path.normalize("NFC") }))).toEqual([{ status: "D", path: name.normalize("NFC") }]);
    expect(removedTests(changes)).toHaveLength(1);
    expect(await ws.changedBetween(start, "feat/names")).toEqual(changes);
    writeFileSync(join(desk.path, "é.txt"), "x\n");
    expect((await ws.uncommitted("Ada")).map((f) => f.normalize("NFC"))).toEqual(["é.txt"]);
  });
});

describe("GitWorkspace: what QA needs", () => {
  it("follows QA's commits, identifies files, diffs them and runs a command in a desk", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Margaret", "feat/qa-check");
    const start = await ws.branchHead("feat/qa-check");
    mkdirSync(join(desk.path, "tests"), { recursive: true });
    writeFileSync(join(desk.path, "tests", "edge.test.js"), "process.exit(1);\n");
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Add edge tests");
    const head = await ws.branchHead("feat/qa-check");
    expect(head).not.toBe(start);
    expect(await ws.changedBetween(start, head)).toEqual([{ status: "A", path: "tests/edge.test.js" }]);

    const ids = await ws.fileIds(head, ["tests/edge.test.js", "nope.js"]);
    expect(ids["tests/edge.test.js"]).toMatch(/^[0-9a-f]{40}$/);
    expect(ids["nope.js"]).toBeNull();

    writeFileSync(join(desk.path, "tests", "edge.test.js"), "process.exit(0);\n");
    git(desk.path, "commit", "-q", "-am", "Loosen it");
    expect(await ws.diffFiles(head, "feat/qa-check", ["tests/edge.test.js"])).toMatch(/-process.exit\(1\);\n\+process.exit\(0\);/);

    expect(await ws.runInDesk("Margaret", "node tests/edge.test.js", 30_000)).toEqual({ exitCode: 0, output: "" });
    expect((await ws.runInDesk("Margaret", "node -e \"console.log('boom'); process.exit(3)\"", 30_000)).exitCode).toBe(3);
  });
});

describe("GitWorkspace: what the reviewer reads", () => {
  it("gives the branch's whole change against the base branch, and says when it was cut", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/review-me");
    writeFileSync(join(desk.path, "theme.js"), "export const theme = 'dark';\n");
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Add theme");
    git(repo, "commit", "-q", "--allow-empty", "-m", "Main moves on"); // not part of the branch's change

    const { patch, cut } = await ws.branchDiff("feat/review-me", 40_000);
    expect(cut).toBe(false);
    expect(patch).toMatch(/theme\.js \| 1 \+/);
    expect(patch).toContain("diff --git a/theme.js b/theme.js");
    expect(patch).toContain("+export const theme = 'dark';");
    expect(await ws.branchDiff("feat/review-me", 40)).toEqual({ patch: patch.slice(0, 40), cut: true });
  });
});

describe("GitWorkspace: what a push would publish", () => {
  it("gives every commit's patch, so a key added and then deleted is still found", async () => {
    const ws = await GitWorkspace.open(repo);
    const desk = await ws.createDesk("Ada", "feat/config");
    const key = ["AKIA", "Q7ZR".repeat(4)].join(""); // built at runtime: this file never holds a whole key
    writeFileSync(join(desk.path, "config.js"), `export const key = "${key}";\n`);
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Add config");
    writeFileSync(join(desk.path, "config.js"), "export const key = process.env.KEY;\n");
    git(desk.path, "commit", "-q", "-am", "Read the key from the environment");

    expect((await ws.branchDiff("feat/config", 40_000)).patch).not.toContain(key); // the final diff looks clean
    expect(await ws.branchSecrets("feat/config")).toEqual([{ kind: "an AWS access key", file: "config.js", line: 1 }]);
  });

  const KEY = ["AKIA", "Q7ZR".repeat(4)].join("");
  const found = (file: string, line = 1) => ({ kind: "an AWS access key", file, line });

  it("looks inside files git calls binary, whatever the file's name", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/binary");
    writeFileSync(join(desk.path, "données.bin"), `\0\n${KEY}\n`);
    writeFileSync(join(desk.path, ".gitattributes"), "*.txt binary\n");
    writeFileSync(join(desk.path, "my notes.txt"), `${KEY}\n`);
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Add files");
    const secrets = await ws.branchSecrets("feat/binary");
    expect(secrets).toHaveLength(2);
    expect(secrets).toContainEqual(found("my notes.txt"));
    expect(secrets).toContainEqual(expect.objectContaining({ line: 2, file: expect.stringMatching(/^donn.*es\.bin$/) as string }));
  });

  it("finds a key added while resolving a merge, and doesn't blame the branch for one main already has", async () => {
    writeFileSync(join(repo, "config.js"), "one\ntwo\n");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "Add config");
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/merge");
    writeFileSync(join(desk.path, "config.js"), "branch\ntwo\n");
    git(desk.path, "commit", "-q", "-am", "Change config");
    writeFileSync(join(repo, "config.js"), `main\ntwo\n${KEY}\n`);
    git(repo, "commit", "-q", "-am", "Change it on main too");
    await ws.mergeBase("Ada");
    writeFileSync(join(desk.path, "config.js"), `both\ntwo\n${KEY}\n`); // the key here is main's own
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Merge main");
    expect(await ws.branchSecrets("feat/merge")).toEqual([]);

    writeFileSync(join(desk.path, "config.js"), `${KEY}\ntwo\n${KEY}\n`);
    writeFileSync(join(desk.path, "new.bin"), `\0${KEY}\n`);
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "--amend", "--no-edit");
    expect(await ws.branchSecrets("feat/merge")).toEqual([found("config.js"), found("new.bin")]);
  });

  it("scans a history of any size to the end", async () => {
    const ws = await open(repo);
    const desk = await ws.createDesk("Ada", "feat/big");
    writeFileSync(join(desk.path, "a-key.js"), `${KEY}\n`); // the oldest commit, so git log prints it last
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Add key");
    writeFileSync(join(desk.path, "package-lock.json"), `${"y".repeat(99)}\n`.repeat(180_000)); // 18 MB
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Add lockfile");
    expect(await ws.branchSecrets("feat/big")).toEqual([found("a-key.js")]);
  }, 30_000);

  it("throws when the history can't be read, instead of finding nothing", async () => {
    const ws = await open(repo);
    await expect(ws.branchSecrets("feat/no-such-branch")).rejects.toThrow(/^git .* failed/);
  });
});

// A stand-in for the gh CLI: answers `auth status` and the issue-comments API from
// a JSON file, and records every call. No network, and no real GitHub account.
const FAKE_GH = `#!/usr/bin/env node
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const dir = process.env.FAKE_GH_DIR;
const args = process.argv.slice(2);
appendFileSync(join(dir, "calls.jsonl"), JSON.stringify(args) + "\\n");
if (args[0] === "auth") process.exit(0);
const comments = JSON.parse(readFileSync(join(dir, "comments.json"), "utf8"));
const method = args.includes("--method") ? args[args.indexOf("--method") + 1] : "GET";
const path = args.find((a) => a.startsWith("repos/"));
const body = (args.find((a) => a.startsWith("body=")) ?? "").slice(5);
const page = Number(/[?&]page=(\\d+)/.exec(path)?.[1] ?? 1); // like GitHub: 100 at a time, oldest first
if (method === "GET") process.stdout.write(JSON.stringify(path.includes("/issues/") ? comments.slice((page - 1) * 100, page * 100) : []));
else if (method === "POST") comments.push({ id: 100 + comments.length, body });
else if (method === "PATCH") comments.find((c) => c.id === Number(path.split("/").pop())).body = body;
// Only after a change: Cubicle reads several lists at once, and one would find the file half-written.
if (method !== "GET") writeFileSync(join(dir, "comments.json"), JSON.stringify(comments));
`;

describe.skipIf(process.platform === "win32")("GitWorkspace: the checks' evidence comment, through gh", () => {
  let ghDir: string;
  let path: string | undefined;
  beforeEach(() => {
    ghDir = mkdtempSync(join(tmpdir(), "cubicle-gh-"));
    writeFileSync(join(ghDir, "gh"), FAKE_GH, { mode: 0o755 });
    writeFileSync(join(ghDir, "comments.json"), JSON.stringify([{ id: 1, body: "Looks good to me" }]));
    path = process.env.PATH;
    process.env.PATH = `${ghDir}:${path}`;
    process.env.FAKE_GH_DIR = ghDir;
    git(repo, "remote", "add", "origin", "https://github.com/acme/shop.git");
  });
  afterEach(() => {
    process.env.PATH = path;
    delete process.env.FAKE_GH_DIR;
    rmSync(ghDir, { recursive: true, force: true });
  });
  const comments = () => JSON.parse(readFileSync(join(ghDir, "comments.json"), "utf8")) as { id: number; body: string }[];
  const calls = () =>
    readFileSync(join(ghDir, "calls.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[]);

  it("posts the comment once, then edits that same comment", async () => {
    const ws = await GitWorkspace.open(repo);
    const url = "https://github.com/acme/shop/pull/7";
    await ws.upsertPullRequestComment(url, "<!-- mark -->", "First\n\n<!-- mark -->");
    expect(comments()).toEqual([
      { id: 1, body: "Looks good to me" },
      { id: 101, body: "First\n\n<!-- mark -->" },
    ]);
    await ws.upsertPullRequestComment(url, "<!-- mark -->", "@second, with = signs\n\n<!-- mark -->");
    expect(comments()).toEqual([
      { id: 1, body: "Looks good to me" },
      { id: 101, body: "@second, with = signs\n\n<!-- mark -->" },
    ]);
    const writes = calls().filter((c) => c.includes("--method"));
    expect(writes.map((c) => c.slice(0, 4))).toEqual([
      ["api", "--method", "POST", "repos/acme/shop/issues/7/comments"],
      ["api", "--method", "PATCH", "repos/acme/shop/issues/comments/101"],
    ]);
    // -f, not -F: a body starting with @ is text, never a file to read.
    expect(writes[1]).toContain("-f");
  });

  it("opens without gh when gh never says whether it's signed in", async () => {
    writeFileSync(join(ghDir, "gh"), "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
    const ws = await GitWorkspace.open(repo, undefined, () => agentEnv(process.env).env, Date.now, { limits: { fetchMs: 60_000, startMs: 500, pushMs: 60_000 } });
    expect(await ws.listIssues()).toBeNull();
  }, 10_000);

  it("reads past the first 100 comments: new feedback, and the comment to edit", async () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, body: `Comment ${i + 1}`, user: { login: "sam", type: "User" } }));
    writeFileSync(join(ghDir, "comments.json"), JSON.stringify([...many, { id: 201, body: "<!-- mark --> old", user: { login: "sam", type: "User" } }]));
    const ws = await GitWorkspace.open(repo);
    const url = "https://github.com/acme/shop/pull/7";
    const feedback = await ws.pullRequestFeedback(url);
    expect(feedback).toHaveLength(201);
    await ws.upsertPullRequestComment(url, "<!-- mark -->", "new <!-- mark -->");
    expect(comments()).toHaveLength(201);
    expect(comments().at(-1)?.body).toBe("new <!-- mark -->");
  });

  it("does nothing for a link that isn't a pull request", async () => {
    const ws = await GitWorkspace.open(repo);
    await ws.upsertPullRequestComment("https://github.com/acme/shop/compare/main...feat/x?expand=1", "<!-- mark -->", "x <!-- mark -->");
    expect(calls().filter((c) => c[0] === "api")).toEqual([]);
  });
});

describe("githubRepoPath", () => {
  it.each([
    ["https://github.com/Eternal128/cubicle.git", "Eternal128/cubicle"],
    ["https://github.com/Eternal128/cubicle", "Eternal128/cubicle"],
    ["git@github.com:Eternal128/cubicle.git", "Eternal128/cubicle"],
    ["ssh://git@github.com/Eternal128/my.repo.git", "Eternal128/my.repo"],
  ])("%s → %s", (url, slug) => expect(githubRepoPath(url)).toBe(slug));

  it("returns null for other hosts", () => {
    expect(githubRepoPath("https://gitlab.com/a/b.git")).toBeNull();
  });
});

describe("the event log", () => {
  it("rotates past a size, keeps the newest few, and never loses the order", async () => {
    const { FilePersistence } = await import("../../src/server/persistence.js");
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-events-")));
    const persistence = new FilePersistence(dir, { rotateBytes: 400, keep: 2 });
    for (let i = 0; i < 400; i++) persistence.append([JSON.stringify({ at: i, type: "team", running: true })]);

    const rotated = persistence.rotated();
    expect(rotated.length).toBe(2);
    const current = readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n");
    // What's kept is the newest events, in order, across the rotated files and the current one.
    const kept = [...rotated, join(dir, "events.jsonl")].flatMap((f) => readFileSync(f, "utf8").trim().split("\n")).map((l) => (JSON.parse(l) as { at: number }).at);
    expect(kept).toEqual([...kept].sort((a, b) => a - b));
    expect(kept.at(-1)).toBe(399);
    expect(current.length).toBeLessThanOrEqual(40);
    // Numbered, so a clock set back can't make the newest look oldest.
    const numbers = rotated.map((f) => Number(/events-(\d{6})-/.exec(f)![1]));
    expect(numbers[1]).toBe(numbers[0]! + 1);
    expect(numbers[0]).toBeGreaterThan(1); // older ones were dropped
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("FilePersistence", () => {
  it("saves state and appends events, and the store restores agents' sessions from it", async () => {
    const { FilePersistence } = await import("../../src/server/persistence.js");
    const { Store } = await import("../../src/server/core/store.js");
    const { initialState } = await import("../../src/server/core/team.js");
    const dir = mkdtempSync(join(tmpdir(), "cubicle-state-"));
    const first = Store.load(initialState("acme", 2, false), new FilePersistence(dir));
    first.updateAgent("ada", { sessionId: "sess-1", costUsd: 0.5 });
    first.addTask("Add tests", "Cover the cart.");
    first.saveNow();

    const second = Store.load(initialState("acme", 2, false), new FilePersistence(dir));
    expect(second.agent("ada")).toMatchObject({ sessionId: "sess-1", costUsd: 0.5, status: "off" });
    expect(second.tasks().map((t) => t.title)).toEqual(["Add tests"]);
    expect(second.running).toBe(false);
    expect(readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").length).toBeGreaterThanOrEqual(2);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("GitWorkspace tickets", () => {
  const commitIn = (path: string, file: string, text: string, message: string) => {
    writeFileSync(join(path, file), text);
    git(path, "add", ".");
    git(path, "commit", "-q", "-m", message);
  };

  it("makes the ticket's branch from the base, and builds parts from it", async () => {
    const ws = await GitWorkspace.open(repo);
    await ws.prepareTicketBranch("feature/PROJ-1-retry");
    expect(git(repo, "rev-parse", "feature/PROJ-1-retry")).toBe(git(repo, "rev-parse", "main"));
    expect(git(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main"); // your copy stays where it was

    const desk = await ws.createDesk("Ada", "cubicle/task_1/client", "feature/PROJ-1-retry");
    commitIn(desk.path, "client.ts", "retry\n", "Retry in the client");
    expect(await ws.branchCommits("cubicle/task_1/client", "feature/PROJ-1-retry")).toEqual(["Retry in the client"]);
  });

  it("refuses a ticket branch checked out in your own copy", async () => {
    git(repo, "switch", "-q", "-c", "feature/PROJ-2");
    const ws = await GitWorkspace.open(repo, "main");
    await expect(ws.prepareTicketBranch("feature/PROJ-2")).rejects.toThrow(/checked out in your own copy/);
  });

  it("folds parts built at the same time into the ticket's branch, away from every desk", async () => {
    const ws = await GitWorkspace.open(repo);
    const ticket = "feature/PROJ-3";
    await ws.prepareTicketBranch(ticket);
    const ada = await ws.createDesk("Ada", "cubicle/t/client", ticket);
    const linus = await ws.createDesk("Linus", "cubicle/t/ui", ticket);
    commitIn(ada.path, "client.ts", "retry\n", "Retry in the client");
    commitIn(linus.path, "ui.ts", "spinner\n", "Show the retry state");

    expect(await ws.foldBranch("cubicle/t/client", ticket, `Fold "Client" into ${ticket}`)).toEqual({ conflicts: [] });
    expect(await ws.foldBranch("cubicle/t/ui", ticket, `Fold "UI" into ${ticket}`)).toEqual({ conflicts: [] });
    expect(git(repo, "show", `${ticket}:client.ts`)).toBe("retry");
    expect(git(repo, "show", `${ticket}:ui.ts`)).toBe("spinner");
    expect(git(repo, "log", "--format=%s", `main..${ticket}`).split("\n")).toContain(`Fold "UI" into ${ticket}`);
    expect(existsSync(join(repo, ".cubicle", "fold"))).toBe(false); // its checkout is gone again
    expect(git(repo, "status", "--porcelain")).toBe("");
  });

  it("leaves the ticket's branch alone on a conflict, and hands the conflict to the part's desk", async () => {
    const ws = await GitWorkspace.open(repo);
    const ticket = "feature/PROJ-4";
    await ws.prepareTicketBranch(ticket);
    const ada = await ws.createDesk("Ada", "cubicle/t/a", ticket);
    const linus = await ws.createDesk("Linus", "cubicle/t/b", ticket);
    commitIn(ada.path, "README.md", "# from Ada\n", "Ada's readme");
    commitIn(linus.path, "README.md", "# from Linus\n", "Linus's readme");
    await ws.foldBranch("cubicle/t/a", ticket, "Fold A");
    const before = git(repo, "rev-parse", ticket);

    expect(await ws.foldBranch("cubicle/t/b", ticket, "Fold B")).toEqual({ conflicts: ["README.md"] });
    expect(git(repo, "rev-parse", ticket)).toBe(before);

    expect(await ws.mergeTicket("Linus", ticket)).toEqual({ conflicts: ["README.md"] });
    expect(readFileSync(join(linus.path, "README.md"), "utf8")).toContain("<<<<<<<");
    commitIn(linus.path, "README.md", "# from both\n", "Resolve");
    expect(await ws.foldBranch("cubicle/t/b", ticket, "Fold B")).toEqual({ conflicts: [] });
    expect(git(repo, "show", `${ticket}:README.md`)).toBe("# from both");
  });
});
