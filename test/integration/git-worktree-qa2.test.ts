// QA: more worktree cases: git status in the worktree, a missing info/ folder, a desk's status.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentEnv } from "../../src/server/runtime/agent-env.js";
import { GitWorkspace } from "../../src/server/workspace/git.js";

let repo: string;
let parent: string;
let tree: string;
const open = (dir: string) => GitWorkspace.open(dir, undefined, () => agentEnv(process.env).env);
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-qa2-repo-")));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "test@example.com");
  git(repo, "config", "user.name", "Test");
  git(repo, "config", "core.hooksPath", "/dev/null");
  writeFileSync(join(repo, "README.md"), "# test\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
  parent = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-qa2-tree-")));
  tree = join(parent, "tree");
  git(repo, "worktree", "add", "-q", "-b", "feat/side", tree);
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(parent, { recursive: true, force: true });
});

describe("worktree: status and exclude file", () => {
  it("git status in the worktree and in the main checkout hides .cubicle/ after a desk is made", async () => {
    const ws = await open(tree);
    await ws.createDesk("Ada", "feat/one");
    expect(existsSync(join(tree, ".cubicle", "desks", "ada"))).toBe(true);
    expect(git(tree, "status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(git(repo, "status", "--porcelain", "--untracked-files=all")).toBe("");
  });

  it("creates info/exclude when the info folder is missing", async () => {
    rmSync(join(repo, ".git", "info"), { recursive: true, force: true });
    await open(tree);
    expect(readFileSync(join(repo, ".git", "info", "exclude"), "utf8")).toBe(".cubicle/\n");
  });

  it("adds a newline before .cubicle/ when the exclude file has none", async () => {
    mkdirSync(join(repo, ".git", "info"), { recursive: true }); // a git template may leave it out
    writeFileSync(join(repo, ".git", "info", "exclude"), "*.log");
    await open(tree);
    expect(readFileSync(join(repo, ".git", "info", "exclude"), "utf8")).toBe("*.log\n.cubicle/\n");
  });

  it("leaves the tracked files and .gitignore of the worktree untouched", async () => {
    await open(tree);
    expect(existsSync(join(tree, ".gitignore"))).toBe(false);
    expect(git(tree, "status", "--porcelain")).toBe("");
  });
});
