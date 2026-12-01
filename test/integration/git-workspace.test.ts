// The real git adapter against a throwaway repo on disk.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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

  it("lists a desk's uncommitted files, new ones included", async () => {
    const ws = await GitWorkspace.open(repo);
    const desk = await ws.createDesk("Margaret", "feat/qa");
    expect(await ws.uncommitted("Margaret")).toEqual([]);
    writeFileSync(join(desk.path, "README.md"), "# changed\n");
    writeFileSync(join(desk.path, "edge.test.ts"), "test\n");
    expect((await ws.uncommitted("Margaret")).sort()).toEqual(["README.md", "edge.test.ts"]);
  });

  it.skipIf(process.platform === "win32")("ends a test run that leaves a process behind, and one that runs too long", async () => {
    const ws = await GitWorkspace.open(repo);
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

  it("leaves the branch for local review when there's no remote", async () => {
    const ws = await GitWorkspace.open(repo);
    expect(await ws.openPullRequest("feat/x", "t", "b")).toBeNull();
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
    const ws = await GitWorkspace.open(repo);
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

describe("GitWorkspace: what QA needs", () => {
  it("follows QA's commits, identifies files, diffs them and runs a command in a desk", async () => {
    const ws = await GitWorkspace.open(repo);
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
    const ws = await GitWorkspace.open(repo);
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
