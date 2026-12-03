// QA: Cubicle on a git worktree, beyond the builder's own cases.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentEnv } from "../../src/server/runtime/agent-env.js";
import { gitWriteDirs } from "../../src/server/runtime/codex.js";
import { GitWorkspace } from "../../src/server/workspace/git.js";

let repo: string;
let parent: string;
let tree: string;
const open = (dir: string) => GitWorkspace.open(dir, undefined, () => agentEnv(process.env).env);
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const exclude = () => join(repo, ".git", "info", "exclude");
const lines = () => readFileSync(exclude(), "utf8").split("\n").filter((l) => l === ".cubicle/");

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-qa-repo-")));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "test@example.com");
  git(repo, "config", "user.name", "Test");
  git(repo, "config", "core.hooksPath", "/dev/null");
  writeFileSync(join(repo, "README.md"), "# test\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
  parent = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-qa-tree-")));
  tree = join(parent, "tree");
  git(repo, "worktree", "add", "-q", "-b", "feat/side", tree);
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(parent, { recursive: true, force: true });
});

describe("worktree: .cubicle/ exclusion", () => {
  it("does not add .cubicle/ again when it is already excluded, even without a trailing newline", async () => {
    mkdirSync(join(repo, ".git", "info"), { recursive: true }); // a git template may leave it out
    writeFileSync(exclude(), "*.log\n.cubicle/");
    await open(tree);
    expect(readFileSync(exclude(), "utf8")).toBe("*.log\n.cubicle/");
  });

  it("works when the exclude file exists but is empty", async () => {
    mkdirSync(join(repo, ".git", "info"), { recursive: true });
    writeFileSync(exclude(), "");
    await open(tree);
    expect(readFileSync(exclude(), "utf8")).toBe(".cubicle/\n");
  });

  it("writes nothing into the per-worktree git dir or the main working tree", async () => {
    await open(tree);
    expect(existsSync(join(repo, ".gitignore"))).toBe(false);
    expect(existsSync(join(repo, ".git", "worktrees", "tree", "info", "exclude"))).toBe(false);
    expect(lines()).toHaveLength(1);
  });

  it("a normal clone still hides .cubicle/ in its own .git/info/exclude", async () => {
    await open(repo);
    expect(lines()).toHaveLength(1);
    mkdirSync(join(repo, ".cubicle"));
    writeFileSync(join(repo, ".cubicle", "x"), "x");
    expect(git(repo, "status", "--porcelain", "--untracked-files=all")).toBe("");
  });
});

describe("worktree: desks and gitWriteDirs", () => {
  it("makes two desks from the worktree, each on its own branch", async () => {
    const ws = await open(tree);
    const a = await ws.createDesk("Ada", "feat/one");
    const b = await ws.createDesk("Bob", "fix/two");
    expect(git(a.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/one");
    expect(git(b.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("fix/two");
    expect(gitWriteDirs(a.path)).toContain(join(repo, ".git", "objects"));
    expect(gitWriteDirs(b.path)).toContain(join(repo, ".git", "refs", "heads", "fix"));
  });

  it("opening the same worktree twice, then making a desk, still works", async () => {
    await open(tree);
    const ws = await open(tree);
    const desk = await ws.createDesk("Ada", "feat/again");
    expect(git(desk.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/again");
    expect(lines()).toHaveLength(1);
  });

  it("gitWriteDirs finds the common dir without a commondir file", async () => {
    const ws = await open(tree);
    const desk = await ws.createDesk("Ada", "feat/x");
    rmSync(join(repo, ".git", "worktrees", "ada", "commondir"), { force: true });
    expect(gitWriteDirs(desk.path)).toContain(join(repo, ".git", "objects"));
  });

  it("gitWriteDirs never includes hooks, config or the main branch's refs", async () => {
    const ws = await open(tree);
    const desk = await ws.createDesk("Ada", "feat/x");
    for (const dir of gitWriteDirs(desk.path)) {
      expect(dir).not.toMatch(/\/hooks(\/|$)/);
      expect(dir).not.toBe(join(repo, ".git"));
      expect(dir).not.toBe(join(repo, ".git", "refs", "heads"));
    }
  });

  it("gitWriteDirs is empty for a normal clone and for a folder with no .git", () => {
    expect(gitWriteDirs(repo)).toEqual([]);
    expect(gitWriteDirs(join(parent, "nope"))).toEqual([]);
  });
});
