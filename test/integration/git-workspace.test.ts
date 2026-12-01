// The real git adapter against a throwaway repo on disk.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GitWorkspace, githubRepoPath } from "../../src/server/workspace/git.js";

let repo: string;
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

describe("GitWorkspace", () => {
  it("refuses a folder that isn't a repo", async () => {
    const plain = mkdtempSync(join(tmpdir(), "cubicle-plain-"));
    await expect(GitWorkspace.open(plain)).rejects.toThrow(/not inside a git repository/);
    rmSync(plain, { recursive: true, force: true });
  });

  it("hides .cubicle from git status", async () => {
    await GitWorkspace.open(repo);
    expect(readFileSync(join(repo, ".git", "info", "exclude"), "utf8")).toContain(".cubicle/");
  });

  it("gives a worker its own worktree and branch, and never touches the main checkout", async () => {
    const ws = await GitWorkspace.open(repo);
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
    const ws = await GitWorkspace.open(repo);
    await ws.createDesk("Ada", "feat/one");
    await ws.createDesk("Ada", "feat/one");
    const desk = await ws.createDesk("Ada", "feat/two");
    expect(git(desk.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/two");
    expect(git(repo, "branch", "--list", "feat/one")).toContain("feat/one");
  });

  it("removes a desk but keeps the branch", async () => {
    const ws = await GitWorkspace.open(repo);
    const desk = await ws.createDesk("Ada", "feat/keep-me");
    await ws.removeDesk("Ada");
    expect(existsSync(desk.path)).toBe(false);
    expect(git(repo, "branch", "--list", "feat/keep-me")).toContain("feat/keep-me");
  });

  it("leaves the branch for local review when there's no remote", async () => {
    const ws = await GitWorkspace.open(repo);
    expect(await ws.openPullRequest("feat/x", "t", "b")).toBeNull();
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
