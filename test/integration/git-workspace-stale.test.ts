// QA: more cases for a half-removed desk folder, against a throwaway repo.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentEnv } from "../../src/server/runtime/agent-env.js";
import { GitWorkspace } from "../../src/server/workspace/git.js";

let repo: string;
let clock = 5000;
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const open = () => GitWorkspace.open(repo, undefined, () => agentEnv(process.env).env, () => clock);
const desks = () => join(repo, ".cubicle", "desks");
const staleFolders = () => readdirSync(desks()).filter((f) => f.startsWith(".stale-"));
const prune = () => rmSync(join(repo, ".git", "worktrees"), { recursive: true, force: true });

beforeEach(() => {
  clock = 5000;
  repo = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-stale-")));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "test@example.com");
  git(repo, "config", "user.name", "Test");
  git(repo, "config", "core.hooksPath", "/dev/null");
  writeFileSync(join(repo, "README.md"), "# test\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("when the folder can't be moved aside (QA)", () => {
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("throws a plain error naming the folder, and leaves it untouched", async () => {
    const ws = await open();
    const desk = await ws.createDesk("Ada", "feat/locked");
    writeFileSync(join(desk.path, "work.txt"), "unsaved");
    prune();
    chmodSync(desks(), 0o555); // entries inside can't be renamed
    try {
      await expect(ws.createDesk("Ada", "feat/locked")).rejects.toThrow(desk.path);
    } finally {
      chmodSync(desks(), 0o755);
    }
    expect(readFileSync(join(desk.path, "work.txt"), "utf8")).toBe("unsaved");
    expect(staleFolders()).toEqual([]);
  });
});

describe("a half-removed desk folder (QA)", () => {
  it("moves aside a folder left with only build cache and a dangling .git file", async () => {
    const ws = await open();
    const desk = await ws.createDesk("Ada", "feat/cache");
    mkdirSync(join(desk.path, "node_modules", ".vitest-cache"), { recursive: true });
    writeFileSync(join(desk.path, "node_modules", ".vitest-cache", "r.json"), "{}");
    prune();

    const again = await ws.createDesk("Ada", "feat/cache");
    const target = join(desks(), ".stale-ada-5000");
    expect(again.saved).toContain(target);
    expect(existsSync(join(target, "node_modules", ".vitest-cache", "r.json"))).toBe(true);
    // Its .git is renamed: left as it was, it would name the new desk's git folder and become a second checkout of it.
    expect(existsSync(join(target, ".git"))).toBe(false);
    expect(existsSync(join(target, ".git.cubicle-stale"))).toBe(true);
    expect(git(target, "rev-parse", "--show-toplevel")).not.toBe(target);
    expect(git(target, "rev-parse", "--show-toplevel")).not.toBe(again.path);
    expect(staleFolders()).toEqual([".stale-ada-5000"]);
  });

  it("recovers when the new desk is for a different branch", async () => {
    const ws = await open();
    const desk = await ws.createDesk("Ada", "feat/old");
    prune();
    const again = await ws.createDesk("Ada", "feat/new");
    expect(again.saved).toContain(".stale-ada-5000");
    expect(git(again.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feat/new");
    expect(git(repo, "branch", "--list", "feat/old")).toContain("feat/old");
    expect(again.path).toBe(desk.path);
  });

  it("keeps the branch's commits when the desk is rebuilt", async () => {
    const ws = await open();
    const desk = await ws.createDesk("Ada", "feat/work");
    writeFileSync(join(desk.path, "a.ts"), "export {};\n");
    git(desk.path, "add", ".");
    git(desk.path, "commit", "-q", "-m", "Add a");
    prune();
    const again = await ws.createDesk("Ada", "feat/work");
    expect(await ws.branchCommits("feat/work")).toEqual(["Add a"]);
    expect(readFileSync(join(again.path, "a.ts"), "utf8")).toBe("export {};\n");
  });

  it("keeps uncommitted work of a half-removed desk in the moved folder, not in the main checkout", async () => {
    const ws = await open();
    const desk = await ws.createDesk("Ada", "feat/dirty");
    writeFileSync(join(desk.path, "wip.txt"), "unsaved");
    writeFileSync(join(desk.path, "README.md"), "# edited\n");
    prune();
    await ws.createDesk("Ada", "feat/dirty");
    const target = join(desks(), ".stale-ada-5000");
    expect(readFileSync(join(target, "wip.txt"), "utf8")).toBe("unsaved");
    expect(readFileSync(join(target, "README.md"), "utf8")).toBe("# edited\n");
    expect(readFileSync(join(repo, "README.md"), "utf8")).toBe("# test\n");
    expect(git(repo, "status", "--porcelain")).toBe("");
    expect(git(repo, "stash", "list")).toBe("");
  });

  it("keeps every folder when it happens twice, even at the same clock time", async () => {
    const ws = await open();
    let desk = await ws.createDesk("Ada", "feat/twice");
    writeFileSync(join(desk.path, "one.txt"), "1");
    prune();
    desk = await ws.createDesk("Ada", "feat/twice");
    writeFileSync(join(desk.path, "two.txt"), "2");
    prune();
    const third = await ws.createDesk("Ada", "feat/twice");
    expect(staleFolders()).toHaveLength(2);
    const contents = staleFolders().flatMap((f) => readdirSync(join(desks(), f)));
    expect(contents).toContain("one.txt");
    expect(contents).toContain("two.txt");
    expect(third.saved).toBeDefined();
  });

  it("uses the clock for the suffix", async () => {
    const ws = await open();
    await ws.createDesk("Ada", "feat/clock");
    prune();
    clock = 777;
    await ws.createDesk("Ada", "feat/clock");
    expect(staleFolders()).toEqual([".stale-ada-777"]);
  });

  it("works with the real clock too", async () => {
    const real = await GitWorkspace.open(repo, undefined, () => agentEnv(process.env).env);
    mkdirSync(real.deskPath("Ada"), { recursive: true });
    writeFileSync(join(real.deskPath("Ada"), "f.txt"), "x");
    const desk = await real.createDesk("Ada", "feat/real-clock");
    expect(desk.saved).toMatch(/\.stale-ada-\d+/);
    expect(staleFolders()).toHaveLength(1);
  });

  it("leaves a healthy desk alone: no saved message, no stale folder", async () => {
    const ws = await open();
    const desk = await ws.createDesk("Ada", "feat/healthy");
    writeFileSync(join(desk.path, "keep.txt"), "x");
    const again = await ws.createDesk("Ada", "feat/healthy");
    expect(again).toEqual({ path: desk.path, branch: "feat/healthy" });
    expect(readFileSync(join(desk.path, "keep.txt"), "utf8")).toBe("x");
    expect(staleFolders()).toEqual([]);
  });

  it("still stashes a healthy desk's uncommitted work and moves nothing aside", async () => {
    const ws = await open();
    const desk = await ws.createDesk("Ada", "feat/one");
    writeFileSync(join(desk.path, "wip.txt"), "x");
    const next = await ws.createDesk("Ada", "feat/two");
    expect(next.saved).toContain("uncommitted file");
    expect(next.saved).not.toContain(".stale-");
    expect(staleFolders()).toEqual([]);
  });

  it("removeDesk on a missing folder does nothing", async () => {
    const ws = await open();
    expect(await ws.removeDesk("Ada")).toBeNull();
    expect(existsSync(desks()) ? staleFolders() : []).toEqual([]);
  });

  it("removeDesk on a half-removed folder moves it aside and says where", async () => {
    const ws = await open();
    const desk = await ws.createDesk("Ada", "feat/rm");
    writeFileSync(join(desk.path, "n.txt"), "n");
    prune();
    const saved = await ws.removeDesk("Ada");
    expect(saved).toContain(join(desks(), ".stale-ada-5000"));
    expect(existsSync(desk.path)).toBe(false);
    expect(readFileSync(join(desks(), ".stale-ada-5000", "n.txt"), "utf8")).toBe("n");
  });

  it("doesn't touch another worker's healthy desk", async () => {
    const ws = await open();
    const bob = await ws.createDesk("Bob", "feat/bob");
    const ada = await ws.createDesk("Ada", "feat/ada");
    prune(); // both are now half-removed folders
    await ws.createDesk("Ada", "feat/ada");
    expect(existsSync(join(bob.path, ".git"))).toBe(true);
    expect(existsSync(ada.path)).toBe(true);
    expect(staleFolders()).toEqual([".stale-ada-5000"]);
  });
});
