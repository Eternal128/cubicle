// QA: when Cubicle's root is itself a git worktree, a redirected desk is still refused.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentEnv } from "../../src/server/runtime/agent-env.js";
import { GitWorkspace, isOwnWorktree } from "../../src/server/workspace/git.js";

let main: string;
let base: string;
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-wtroot-")));
  main = join(base, "main");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  git(main, "config", "user.email", "test@example.com");
  git(main, "config", "user.name", "Test");
  writeFileSync(join(main, "README.md"), "# t\n");
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", "init");
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe.skipIf(process.platform === "win32")("a root that is a worktree", () => {
  it("refuses a desk redirected at an evil git folder, and the script never runs", async () => {
    const linked = join(base, "linked");
    git(main, "worktree", "add", "-q", linked, "-b", "side");
    const ws = await GitWorkspace.open(linked, undefined, () => agentEnv(process.env).env);
    const desk = await ws.createDesk("Ada", "feat/x");
    expect(await isOwnWorktree(desk.path, linked)).toBe(true);

    const marker = join(base, "ran");
    const script = join(base, "x.sh");
    writeFileSync(script, `#!/bin/sh\necho ran > "${marker}"\n`, { mode: 0o755 });
    const evil = join(desk.path, "evil");
    git(desk.path, "clone", "-q", "--bare", main, evil);
    git(desk.path, "--git-dir", evil, "config", "core.bare", "false");
    git(desk.path, "--git-dir", evil, "config", "core.fsmonitor", script);
    writeFileSync(join(desk.path, ".git"), "gitdir: ./evil\n");

    expect(await isOwnWorktree(desk.path, linked)).toBe(false);
    await expect(ws.removeDesk("Ada")).rejects.toThrow(/left where it is/);
    await expect(ws.createDesk("Ada", "feat/x")).rejects.toThrow(/left where it is/);
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(desk.path)).toBe(true);
  });

  it("refuses a desk whose .git points at the main checkout's own worktree entry for the root", async () => {
    const linked = join(base, "linked");
    git(main, "worktree", "add", "-q", linked, "-b", "side");
    const ws = await GitWorkspace.open(linked, undefined, () => agentEnv(process.env).env);
    const desk = await ws.createDesk("Ada", "feat/y");
    // The root's own git dir sits under worktrees/ of the same common dir, but isn't this desk's.
    writeFileSync(join(desk.path, ".git"), `gitdir: ${git(linked, "rev-parse", "--absolute-git-dir")}\n`);
    expect(await isOwnWorktree(desk.path, linked)).toBe(false);
    await expect(ws.uncommitted("Ada")).rejects.toThrow(/left where it is/);
  });
});
