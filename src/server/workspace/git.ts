// The real Workspace: one git worktree per worker under .cubicle/desks/, and
// the gh CLI for pull requests. Every command runs with an argument list,
// never through a shell, so task titles can't inject anything.
import { execFile, spawn } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { Issue } from "../../shared/types.js";
import { checkOutsideReason } from "../core/pr-health.js";
import { PatchScan, type SecretFinding } from "../core/secret-scan.js";
import { existingPaths, secretPaths, testSandbox } from "./test-sandbox.js";
import type { Desk, FileChange, PrCheck, PullRequest, PullRequestHealth, PullRequestState, ReviewItem, Workspace } from "./types.js";

const run = promisify(execFile);

// GitHub's rate limit: after a "slow down", don't call it again for a while,
// doubling the wait each time it happens again (5 minutes, up to an hour).
let pausedUntil = 0;
let pauseMs = 5 * 60_000;

export class CommandError extends Error {
  constructor(
    readonly command: string,
    readonly stderr: string,
  ) {
    super(`${command} failed: ${stderr.trim().split("\n").slice(-3).join(" ") || "no output"}`);
  }
}

/** How long a command that talks to GitHub (or another remote) may take. Cubicle's loops wait for it, so it must end. */
export interface NetworkLimits {
  /** A fetch, or one gh call. */
  fetchMs: number;
  /** Asking gh at start whether it's signed in: Cubicle can't open until it answers. Out of time counts as not signed in. */
  startMs: number;
  /** A push: longer, since your own pre-push hooks run in it. */
  pushMs: number;
}
const NETWORK_LIMITS: NetworkLimits = { fetchMs: 2 * 60_000, startMs: 20_000, pushMs: 15 * 60_000 };

/** `timeoutMs` 0 means no limit, for commands that stay on this machine. */
async function exec(cmd: string, args: string[], cwd: string, extraEnv: Record<string, string> = {}, timeoutMs = 0): Promise<string> {
  try {
    // No prompts: nobody would see git ask for a password here, and it would wait for one until the limit.
    const env = { ...process.env, GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0", ...extraEnv };
    const { stdout } = await run(cmd, args, { cwd, maxBuffer: 16 * 1024 * 1024, timeout: timeoutMs, env });
    if (cmd === "gh") pauseMs = 5 * 60_000;
    return stdout.trim();
  } catch (error) {
    const e = error as { stderr?: string; message: string; killed?: boolean; code?: unknown };
    // Killed with no error code of its own (output past maxBuffer has one): the time limit.
    const timedOut = timeoutMs > 0 && e.killed === true && typeof e.code !== "string";
    const stderr = timedOut ? `no answer after ${Math.round(timeoutMs / 1000)} seconds. Check the network, then try again.` : (e.stderr ?? e.message);
    if (cmd === "gh" && /rate limit|secondary rate|abuse detection/i.test(stderr)) {
      pausedUntil = Date.now() + pauseMs;
      pauseMs = Math.min(pauseMs * 2, 60 * 60_000);
    }
    throw new CommandError(`${cmd} ${args[0] ?? ""}`, stderr);
  }
}

/** Reading history for the secret scan: real objects, never a replacement ref an agent added, and names as they are. */
const SCAN_GIT = ["--no-replace-objects", "-c", "core.quotePath=false"];
/** --text: git would print only "Binary files differ" for a file with a NUL byte, or one .gitattributes calls binary. */
const SCAN_PATCH = ["--patch", "--unified=0", "--text", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/"];

/**
 * For git commands Cubicle runs in (or into) a desk. A desk's branch is the
 * agents' work, hook scripts included (a tracked core.hooksPath like .husky),
 * and Cubicle's own git runs with your full environment: so no hooks there.
 * Nor any git run inside a nested repo the desk holds: that git reads the
 * nested repo's own config, which an agent wrote (a clean filter, a fetch
 * command). Status and diff in a desk also pass --ignore-submodules=all,
 * since a .gitmodules file outranks diff.ignoreSubmodules.
 */
export const NO_HOOKS = [
  "-c",
  `core.hooksPath=${process.platform === "win32" ? "NUL" : "/dev/null"}`,
  "-c",
  "core.fsmonitor=false",
  "-c",
  "submodule.recurse=false",
  "-c",
  "fetch.recurseSubmodules=false",
  "-c",
  "diff.ignoreSubmodules=all",
];

/**
 * Is `path` a git worktree of the repo at `root`, and really its own? An agent
 * can rewrite a desk's .git file to `gitdir: ./evil`, a git folder it controls,
 * whose config can run a script (core.fsmonitor and friends) the next time
 * Cubicle runs git there, with Cubicle's environment. So before any other git
 * command in a desk: its common dir must be the root's, its git dir must be a
 * folder under <common>/worktrees/, and that folder must point back at this
 * desk's own .git file. These rev-parse calls only read; they run no hooks.
 *
 * Returns the folders it checked, or null. Every later git command in the desk
 * must run with them pinned (see deskGit): a plain yes/no would leave a gap in
 * which an agent could swap .git between the check and the next command. The
 * two paths come from one rev-parse call, so they can't come from two different .git files.
 */
export async function checkDesk(path: string, root: string, rootCommonDir?: string): Promise<TrustedDesk | null> {
  try {
    const rootCommon = rootCommonDir ?? (await commonDirOf(root));
    const [commonOut, gitOut] = (await exec("git", [...NO_HOOKS, "rev-parse", "--git-common-dir", "--git-dir"], path)).split("\n");
    if (!commonOut || !gitOut) return null;
    const commonDir = realpathSync(resolve(path, commonOut));
    const gitDir = realpathSync(resolve(path, gitOut));
    if (commonDir !== rootCommon) return null;
    if (dirname(gitDir) !== join(rootCommon, "worktrees")) return null;
    // git records where each worktree's .git file is: it has to be this desk's.
    const workTree = realpathSync(path);
    const backlink = readFileSync(join(gitDir, "gitdir"), "utf8").trim();
    if (realpathSync(backlink) !== join(workTree, ".git")) return null;
    return { path, gitDir, commonDir, workTree };
  } catch {
    return null;
  }
}

/** Just the yes or no of checkDesk. Anything that goes on to run git in the desk wants checkDesk and deskGit instead. */
export async function isOwnWorktree(path: string, root: string): Promise<boolean> {
  return (await checkDesk(path, root)) !== null;
}

/** A desk that passed checkDesk, with the git folders it was checked against. */
export interface TrustedDesk {
  path: string;
  gitDir: string;
  commonDir: string;
  workTree: string;
}

/** The real path of the folder `path` would sit in, resolving symlinks in the part of it that exists. */
function realParent(path: string): string {
  let dir = dirname(path);
  const rest: string[] = [];
  while (!existsSync(dir) && dirname(dir) !== dir) {
    rest.unshift(basename(dir));
    dir = dirname(dir);
  }
  return join(realpathSync(dir), ...rest);
}

/** The real path of the root's shared git folder. It can't change while Cubicle runs. */
async function commonDirOf(root: string): Promise<string> {
  return realpathSync(resolve(root, await exec("git", [...NO_HOOKS, "rev-parse", "--git-common-dir"], root)));
}

/**
 * Runs git in a trusted desk with the folders the check approved pinned in the
 * environment, so git never reads the desk's .git file (or a commondir file) again.
 */
export function deskGit(desk: TrustedDesk, ...args: string[]): Promise<string> {
  return timedDeskGit(desk, 0, ...args);
}

/** deskGit with a time limit, for a fetch. */
function timedDeskGit(desk: TrustedDesk, timeoutMs: number, ...args: string[]): Promise<string> {
  return exec("git", [...NO_HOOKS, ...args], desk.path, { GIT_DIR: desk.gitDir, GIT_COMMON_DIR: desk.commonDir, GIT_WORK_TREE: desk.workTree }, timeoutMs);
}

export interface GitWorkspaceOptions {
  /**
   * Files in the repo QA's sandboxed test run can't read: Cubicle's own secrets and your .env files, as for the
   * agents' commands. Asked before each run, so a new .env counts. The caller knows them; this adapter can't import the runtime's.
   */
  privatePaths?: (root: string) => string[];
  /** Tests shorten these. */
  limits?: NetworkLimits;
}

export class GitWorkspace implements Workspace {
  readonly name = "git";

  private constructor(
    readonly root: string,
    readonly repoName: string,
    readonly baseBranch: string,
    private readonly hasRemote: boolean,
    private readonly originUrl: string | null,
    private readonly hasGh: boolean,
    private readonly commandEnv: () => Record<string, string>,
    private readonly rootCommonDir: string,
    private readonly now: () => number = Date.now,
    private readonly limits: NetworkLimits = NETWORK_LIMITS,
    private readonly privatePaths: (root: string) => string[] = () => [],
  ) {}

  /** Ends each command runInDesk has under way. */
  private readonly deskRuns = new Set<() => void>();

  close(): void {
    for (const abandon of this.deskRuns) abandon();
    this.deskRuns.clear();
  }

  private gh(args: string[]): Promise<string> {
    return exec("gh", args, this.root, {}, this.limits.fetchMs);
  }

  /**
   * Opens the repo containing `dir`. Throws a readable error if it isn't one.
   * @param commandEnv What QA's test command gets: the same as agents (your
   * shell minus its secrets, plus what you configured), since a desk holds
   * agent-written code. The caller builds it; this adapter can't import the runtime's.
   */
  static async open(dir: string, baseBranch: string | undefined, commandEnv: () => Record<string, string>, now: () => number = Date.now, options: GitWorkspaceOptions = {}): Promise<GitWorkspace> {
    const limits = options.limits ?? NETWORK_LIMITS;
    let root: string;
    try {
      root = await exec("git", ["rev-parse", "--show-toplevel"], dir);
    } catch {
      throw new Error(`${dir} is not inside a git repository. Run Cubicle from a repo, or pass --repo <path>.`);
    }
    const head = await exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], root).catch(() => "HEAD");
    if (head === "HEAD" && !baseBranch) {
      throw new Error("The repo has no commits or a detached HEAD. Make a first commit, or pass a base branch in .cubicle/config.json.");
    }
    const remotes = await exec("git", ["remote"], root).catch(() => "");
    const hasRemote = remotes.split("\n").includes("origin");
    const originUrl = hasRemote ? await exec("git", ["remote", "get-url", "origin"], root).catch(() => null) : null;
    const hasGh = await exec("gh", ["auth", "status"], root, {}, limits.startMs).then(
      () => true,
      () => false,
    );
    const rootCommonDir = await commonDirOf(root);
    const workspace = new GitWorkspace(root, basename(root), baseBranch ?? head, hasRemote, originUrl, hasGh, commandEnv, rootCommonDir, now, limits, options.privatePaths);
    await workspace.hideCubicleDir();
    return workspace;
  }

  /** Keeps .cubicle/ out of `git status` without touching the repo's .gitignore. */
  private async hideCubicleDir() {
    // Ask git where it is: in a worktree `.git` is a file, and info/exclude lives
    // in the git folder all checkouts share. The answer can be relative to root.
    const exclude = resolve(this.root, await exec("git", ["rev-parse", "--git-path", "info/exclude"], this.root));
    mkdirSync(dirname(exclude), { recursive: true });
    const current = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
    if (!current.split("\n").includes(".cubicle/")) appendFileSync(exclude, `${current.endsWith("\n") || !current ? "" : "\n"}.cubicle/\n`);
  }

  deskPath(workerName: string): string {
    return join(this.root, ".cubicle", "desks", workerName.toLowerCase());
  }

  /**
   * Throws, running nothing else there, unless the desk at `path` is really this
   * repo's own worktree. Hands back the checked folders: run the desk's git
   * through deskGit with them, never with a bare path.
   */
  private async trustDesk(path: string, workerName: string): Promise<TrustedDesk> {
    const desk = await checkDesk(path, this.root, this.rootCommonDir);
    if (desk) {
      // An agent that can write its own git folder could point the desk's HEAD
      // at the base branch; then Cubicle's own merges (catching up, folding)
      // would land on it. Read from the file, so no git runs to tell.
      const head = readFileSync(join(desk.gitDir, "HEAD"), "utf8").trim();
      if (head === `ref: refs/heads/${this.baseBranch}`) {
        throw new Error(
          `${workerName}'s desk at ${path} is on ${this.baseBranch} (its HEAD was moved there), so Cubicle ran no git there: it would have merged into ${this.baseBranch}. The folder was left where it is. Move or delete it yourself, then try again.`,
        );
      }
      await this.refuseNestedRepos(desk, workerName, await deskGit(desk, "ls-files", "--stage", "-z"));
      return desk;
    }
    throw new Error(
      `${workerName}'s desk at ${path} isn't a git worktree of this repo (its .git points somewhere else), so Cubicle ran no git there. The folder was left where it is. Move or delete it yourself, then try again.`,
    );
  }

  /**
   * Throws if the desk records a nested repo (a submodule entry, mode 160000)
   * that has a .git of its own on disk. Merge, stash and status look inside
   * one by running git there, and that git reads the nested repo's config,
   * which an agent wrote: a clean filter would run as Cubicle, with your
   * environment. No flag turns that off for every command, so Cubicle runs no
   * git in such a desk. `listing` is ls-files --stage -z or ls-tree -r -z
   * output; neither looks inside a nested repo.
   */
  private async refuseNestedRepos(desk: TrustedDesk, workerName: string, listing: string): Promise<void> {
    for (const entry of listing.split("\0")) {
      const tab = entry.indexOf("\t");
      if (tab < 0 || !entry.startsWith("160000 ")) continue;
      const at = entry.slice(tab + 1);
      if (existsSync(join(desk.workTree, at, ".git"))) {
        throw new Error(
          `${workerName}'s desk at ${desk.path} holds a nested git repo at ${at} (recorded as a submodule), so Cubicle ran no git there: git would run that repo's own config. The folder was left where it is. Remove ${at}/.git or the submodule entry, then try again.`,
        );
      }
    }
  }

  private async branchExists(branch: string): Promise<boolean> {
    try {
      await exec("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], this.root);
      return true;
    } catch {
      return false;
    }
  }

  async createDesk(workerName: string, branch: string, from = this.baseBranch): Promise<Desk> {
    const path = this.deskPath(workerName);
    let saved: string | null = null;
    // A folder a removal left half done (no working git link) is moved aside by
    // removeDesk, so the worktree below can be made fresh. It runs no git there.
    if (existsSync(path) && !this.halfRemoved(path)) {
      const desk = await this.trustDesk(path, workerName);
      const current = await deskGit(desk, "rev-parse", "--abbrev-ref", "HEAD").catch(() => null);
      if (current === branch) {
        await this.catchUp(desk, branch);
        return { path, branch };
      }
      // Mid-merge or mid-rebase (HEAD is detached while rebasing): leave the desk
      // as it is, so the agent can finish or abort it, rather than wedge on it.
      if (await this.midOperation(desk)) {
        const on = current === "HEAD" ? await this.rebasing(desk) : current;
        if (on === branch || on === null) return { path, branch };
        throw new Error(`${workerName}'s desk is in the middle of a merge or rebase on ${on}. Finish or abort it there first.`);
      }
    }
    if (existsSync(path)) saved = await this.removeDesk(workerName);
    mkdirSync(join(this.root, ".cubicle", "desks"), { recursive: true });
    const args = (await this.branchExists(branch))
      ? ["worktree", "add", path, branch]
      : ["worktree", "add", "-b", branch, path, from];
    try {
      await exec("git", [...NO_HOOKS, ...args], this.root);
    } catch (error) {
      // Don't lose the news that the old desk's work was saved.
      throw saved ? new Error(`${(error as Error).message} (Before that: ${saved})`) : error;
    }
    await this.catchUp(await this.trustDesk(path, workerName), branch);
    return saved ? { path, branch, saved } : { path, branch };
  }

  /**
   * If the branch is on GitHub and has commits the desk doesn't (a reviewer
   * pushed a suggestion), fast-forward to them. Never rewrites local work.
   */
  private async catchUp(desk: TrustedDesk, branch: string) {
    if (!this.hasRemote) return;
    try {
      await timedDeskGit(desk, this.limits.fetchMs, "fetch", "--quiet", "origin", branch);
      await deskGit(desk, "merge", "--ff-only", "--quiet", `origin/${branch}`);
    } catch {
      // Not pushed yet, diverged, or the remote didn't answer: leave the desk as it is.
    }
  }

  async listIssues(): Promise<Issue[] | null> {
    if (!this.hasGh || !this.originUrl || !githubRepoPath(this.originUrl)) return null;
    try {
      const out = await this.gh(["issue", "list", "--state", "open", "--limit", "30", "--json", ISSUE_FIELDS]);
      return parseIssues(out);
    } catch {
      return null;
    }
  }

  async issue(number: number): Promise<Issue | null> {
    if (!this.hasGh || !Number.isInteger(number) || number < 1) return null;
    try {
      const out = await this.gh(["issue", "view", String(number), "--json", `${ISSUE_FIELDS},state`]);
      const raw = JSON.parse(out) as { state?: string };
      return raw.state === "OPEN" ? (parseIssues(`[${out}]`)?.[0] ?? null) : null;
    } catch {
      return null;
    }
  }

  async removeDesk(workerName: string): Promise<string | null> {
    const path = this.deskPath(workerName);
    let saved: string | null = null;
    if (existsSync(path)) {
      let failed: string | null = null;
      if (!this.halfRemoved(path)) {
        const desk = await this.trustDesk(path, workerName);
        // Never throw away work: anything the worker didn't commit is stashed
        // first. If that fails, the desk stays, and so does the work.
        saved = await this.saveUncommitted(desk, workerName);
        failed = await exec("git", ["worktree", "remove", "--force", path], this.root).then(
          () => null,
          (error: Error) => error.message,
        );
      }
      // Still there with no working git link: a removal failed partway (or the
      // folder was never a desk). Move it aside, since it may hold work.
      if (existsSync(path) && this.halfRemoved(path)) {
        const moved = this.moveAside(path, workerName);
        saved = saved ? `${saved} ${moved}` : moved;
      } else if (failed && existsSync(path)) {
        // Said, not swallowed: a desk left behind needs you.
        throw new Error(`Couldn't remove ${workerName}'s desk at ${path}: ${failed}${saved ? ` (Before that: ${saved})` : ""}`);
      }
    }
    await exec("git", ["worktree", "prune"], this.root).catch(() => undefined);
    return saved;
  }

  async freeBranch(workerName: string): Promise<void> {
    const path = this.deskPath(workerName);
    if (!existsSync(path)) return;
    const desk = await this.trustDesk(path, workerName);
    await deskGit(desk, "checkout", "--quiet", "--detach");
  }

  /**
   * Whether the desk folder at `path` was left half removed, told without
   * running any git there: it has no .git at all, or its .git file points into
   * this repo's worktrees folder at an entry git no longer has (pruned). Such a
   * folder can't steer git anywhere, so it's safe to move aside. A .git that
   * points anywhere else is not this: trustDesk refuses it and leaves it alone.
   */
  private halfRemoved(path: string): boolean {
    const dotGit = join(path, ".git");
    let isFile: boolean;
    try {
      isFile = lstatSync(dotGit).isFile();
    } catch {
      return true; // no .git at all
    }
    if (!isFile) return false;
    const line = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, "utf8"));
    if (!line) return false;
    const target = resolve(path, line[1]!.trim());
    if (existsSync(target)) return false;
    return realParent(target) === join(this.rootCommonDir, "worktrees");
  }

  /**
   * Renames a desk folder to .cubicle/desks/.stale-<name>-<time>. Never deletes
   * it. Its .git file is renamed too: it names the worktree folder git will
   * give the next desk of the same name, so left as it was, the moved folder
   * would turn into a second checkout of that new desk. Says where it went.
   */
  private moveAside(path: string, workerName: string): string {
    const base = join(dirname(path), `.stale-${workerName.toLowerCase()}-${this.now()}`);
    let target = base;
    for (let n = 2; existsSync(target); n++) target = `${base}-${n}`;
    try {
      renameSync(path, target);
    } catch (error) {
      throw new Error(`${workerName}'s desk folder ${path} is half-removed and couldn't be moved aside (${(error as Error).message}). Move or delete that folder yourself, then try again.`);
    }
    const link = join(target, ".git");
    let unlinked = false;
    try {
      if (lstatSync(link).isFile()) {
        renameSync(link, join(target, ".git.cubicle-stale"));
        unlinked = true;
      }
    } catch {
      // No .git left in it: nothing to unlink.
    }
    return `${workerName}'s desk folder was left half-removed (it wasn't a working checkout), so Cubicle moved it to ${target} instead of deleting it.${unlinked ? " Its .git file is now .git.cubicle-stale, so git there won't touch any desk." : ""} Look there for unsaved work, and delete it when you're done.`;
  }

  /** The branch a rebase under way is rebasing, if git recorded it. */
  private async rebasing(desk: TrustedDesk): Promise<string | null> {
    for (const dir of ["rebase-merge", "rebase-apply"]) {
      const at = await deskGit(desk, "rev-parse", "--git-path", `${dir}/head-name`).catch(() => null);
      const file = at ? (isAbsolute(at) ? at : join(desk.path, at)) : null;
      if (file && existsSync(file)) return readFileSync(file, "utf8").trim().replace(/^refs\/heads\//, "");
    }
    return null;
  }

  /** A merge, rebase, cherry-pick or revert is under way in this checkout. */
  private async midOperation(desk: TrustedDesk): Promise<boolean> {
    for (const marker of ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
      const at = await deskGit(desk, "rev-parse", "--git-path", marker).catch(() => null);
      if (at && existsSync(isAbsolute(at) ? at : join(desk.path, at))) return true;
    }
    return false;
  }

  /**
   * Saves what a desk holds that removing it would lose: uncommitted changes
   * (new files included) go to a stash, and commits on a detached HEAD get a
   * ref. Says where they went, or null if there was nothing. Throws, keeping
   * the desk, if something can't be saved.
   */
  private async saveUncommitted(desk: TrustedDesk, workerName: string): Promise<string | null> {
    const status = await deskGit(desk, "status", "--porcelain", "--untracked-files=all", "--ignore-submodules=all").catch((error: Error) => {
      // Not "nothing to save": the folder can be full of work. (One with no working git link never gets here: it's moved aside.)
      throw new Error(`Cubicle couldn't tell whether ${workerName}'s desk has uncommitted work, so it was left as it is (${error.message}). Fix or move ${desk.path} yourself, then try again.`);
    });
    const branch = await deskGit(desk, "symbolic-ref", "-q", "--short", "HEAD").catch(() => null);
    const notes: string[] = [];

    if (!branch) {
      // Commits made on a detached HEAD would be unreachable once the desk goes.
      const ref = `refs/cubicle/saved/${workerName.toLowerCase()}-${Date.now()}`;
      await deskGit(desk, "update-ref", ref, await deskGit(desk, "rev-parse", "HEAD"));
      notes.push(`Its commits are kept at ${ref}.`);
    }

    if (status !== "") {
      const label = `Cubicle: ${workerName}'s uncommitted work on ${branch ?? "a detached HEAD"}`;
      const count = async () => (await deskGit(desk, "stash", "list").catch(() => "")).split("\n").filter(Boolean).length;
      const before = await count();
      try {
        await deskGit(desk, "stash", "push", "--include-untracked", "--message", label);
      } catch (error) {
        throw new Error(`${workerName}'s desk has uncommitted changes that couldn't be saved, so it was left as it is (${(error as Error).message}).`);
      }
      // git can say "nothing to save" and succeed (changes inside a submodule): then nothing was saved.
      if ((await count()) <= before) {
        throw new Error(`${workerName}'s desk has changes git can't stash (inside a submodule?), so it was left as it is.`);
      }
      const files = status.split("\n").length;
      notes.unshift(`${workerName} left ${files === 1 ? "1 uncommitted file" : `${files} uncommitted files`} on ${branch ?? "a detached HEAD"}. Cubicle saved them before clearing the desk: run \`git stash list\` and look for "${label}".`);
    } else if (notes.length > 0) {
      notes.unshift(`${workerName}'s desk was on a detached HEAD.`);
    }

    // git leaves ignored files out of a stash. Say which ones go, beyond build output and dependencies.
    const ignored = (await deskGit(desk, "ls-files", "--others", "--ignored", "--exclude-standard", "--directory").catch(() => ""))
      .split("\n")
      .filter((f) => f && !GENERATED.test(f));
    if (ignored.length > 0 && notes.length > 0) notes.push(`Not saved, because git ignores them: ${ignored.slice(0, 5).join(", ")}${ignored.length > 5 ? "…" : ""}.`);
    return notes.length > 0 ? notes.join(" ") : null;
  }

  async lobbyPath(workerName: string): Promise<string> {
    const path = join(this.root, ".cubicle", "lobby", workerName.toLowerCase());
    mkdirSync(path, { recursive: true });
    return path;
  }

  /**
   * What a branch's own work is measured from: the newer of the local base and
   * origin's copy. update_from_main merges origin's base into a desk, and
   * Cubicle never moves your local base, so measured from it the commits main
   * gained would count as the builder's (an AI co-author line, a deleted test).
   * Local ahead of origin, or the two apart, keeps the local base, as before.
   */
  private async compareBase(): Promise<string> {
    if (!this.hasRemote) return this.baseBranch;
    const remote = `origin/${this.baseBranch}`;
    const newer = await exec("git", ["merge-base", "--is-ancestor", this.baseBranch, remote], this.root).then(
      () => true,
      () => false,
    );
    return newer ? remote : this.baseBranch;
  }

  async branchCommits(branch: string, from?: string): Promise<string[]> {
    const out = await exec("git", ["log", `${from ?? (await this.compareBase())}..${branch}`, "--format=%B%x00"], this.root);
    return out
      .split("\0")
      .map((m) => m.trim())
      .filter(Boolean);
  }

  async openPullRequest(branch: string, title: string, body: string, tip?: string): Promise<PullRequest | null> {
    if (!this.hasRemote) return null;
    // A commit id can't be an upstream, so --set-upstream only goes with the branch name.
    const args = tip ? ["origin", `${tip}:refs/heads/${branch}`] : ["--set-upstream", "origin", `${branch}:${branch}`];
    await exec("git", ["push", ...args], this.root, {}, this.limits.pushMs);
    if (!this.hasGh) {
      // Pushed, but no signed-in gh to open the PR: hand back GitHub's own "open a PR" page.
      const slug = this.originUrl ? githubRepoPath(this.originUrl) : null;
      if (!slug) return null;
      return { url: `https://github.com/${slug}/compare/${this.baseBranch}...${branch}?expand=1`, number: null, manual: true };
    }
    try {
      const url = await this.gh(["pr", "create", "--head", branch, "--base", this.baseBranch, "--title", title, "--body", body]);
      return { url: url.split("\n").pop() ?? url, number: prNumber(url) };
    } catch (error) {
      // Already open (a retry after a push fix): return the existing PR.
      if (error instanceof CommandError && /already exists/i.test(error.stderr)) {
        const url = await this.gh(["pr", "view", branch, "--json", "url", "--jq", ".url"]);
        return { url, number: prNumber(url) };
      }
      throw error;
    }
  }

  async pullRequestState(url: string): Promise<PullRequestState> {
    const state = await this.gh(["pr", "view", url, "--json", "state", "--jq", ".state"]);
    return state === "MERGED" ? "merged" : state === "CLOSED" ? "closed" : "open";
  }

  /** Every item of a GitHub API list. GitHub gives 100 at most at a time, oldest first, so the newest are on the last page. */
  private async ghPages(path: string): Promise<unknown[]> {
    const all: unknown[] = [];
    for (let page = 1; ; page++) {
      const items = z.array(z.unknown()).parse(JSON.parse(await this.gh(["api", `${path}?per_page=100&page=${page}`])));
      all.push(...items);
      if (items.length < 100) return all;
    }
  }

  async pullRequestFeedback(url: string): Promise<ReviewItem[]> {
    const pr = parsePrUrl(url);
    if (!pr) return [];
    const get = (path: string) => this.ghPages(`repos/${pr.owner}/${pr.repo}/${path}`);
    const [reviews, inline, comments] = await Promise.all([
      get(`pulls/${pr.number}/reviews`),
      get(`pulls/${pr.number}/comments`),
      get(`issues/${pr.number}/comments`),
    ]);
    return parseFeedback(reviews, inline, comments);
  }

  async replyToPullRequest(url: string, body: string): Promise<void> {
    await this.gh(["pr", "comment", url, "--body", body]);
  }

  async upsertPullRequestComment(url: string, marker: string, body: string): Promise<void> {
    const pr = parsePrUrl(url);
    if (!pr) return;
    const repo = `repos/${pr.owner}/${pr.repo}`;
    const id = commentWith(await this.ghPages(`${repo}/issues/${pr.number}/comments`), marker);
    // -f sends the body as a plain string (-F would read a value starting with @ as a file).
    if (id !== null) await this.gh(["api", "--method", "PATCH", `${repo}/issues/comments/${id}`, "-f", `body=${body}`]);
    else await this.gh(["api", "--method", "POST", `${repo}/issues/${pr.number}/comments`, "-f", `body=${body}`]);
  }

  async pullRequestHealth(url: string): Promise<PullRequestHealth> {
    const out = await this.gh(["pr", "view", url, "--json", "reviewDecision,mergeable,statusCheckRollup"]);
    return parseHealth(JSON.parse(out) as unknown);
  }

  async pullRequestChecks(url: string): Promise<PrCheck[]> {
    const out = await this.gh(["pr", "view", url, "--json", "statusCheckRollup"]);
    return parseChecks(JSON.parse(out) as unknown);
  }

  async mergeBase(workerName: string): Promise<{ conflicts: string[] }> {
    const path = this.deskPath(workerName);
    const base = this.hasRemote ? `origin/${this.baseBranch}` : this.baseBranch;
    const desk = await this.trustDesk(path, workerName);
    if (this.hasRemote) await timedDeskGit(desk, this.limits.fetchMs, "fetch", "--quiet", "origin", this.baseBranch);
    return this.mergeIn(desk, base, workerName);
  }

  async mergeTicket(workerName: string, ticketBranch: string): Promise<{ conflicts: string[] }> {
    const path = this.deskPath(workerName);
    return this.mergeIn(await this.trustDesk(path, workerName), ticketBranch, workerName);
  }

  /** Merges `ref` into the checkout at `path`, leaving conflicts in place for whoever works there. */
  private async mergeIn(desk: TrustedDesk, ref: string, workerName: string): Promise<{ conflicts: string[] }> {
    // What's merged in can add a submodule entry where the desk has a nested repo.
    await this.refuseNestedRepos(desk, workerName, await deskGit(desk, "ls-tree", "-r", "-z", ref));
    try {
      await deskGit(desk, "merge", "--no-edit", ref);
      return { conflicts: [] };
    } catch (error) {
      const conflicts = await this.unmerged(desk);
      if (conflicts.length === 0) throw error; // failed for another reason
      return { conflicts };
    }
  }

  private async unmerged(desk: TrustedDesk): Promise<string[]> {
    const out = await deskGit(desk, "diff", "--name-only", "-z", "--diff-filter=U", "--ignore-submodules=all").catch(() => "");
    return out.split("\0").filter(Boolean);
  }

  /** Where a branch is checked out, if anywhere (the repo itself, or a worktree). */
  private async checkedOutAt(branch: string): Promise<string | null> {
    const list = await exec("git", ["worktree", "list", "--porcelain"], this.root).catch(() => "");
    for (const block of list.split("\n\n")) {
      const lines = block.split("\n");
      const path = lines.find((l) => l.startsWith("worktree "))?.slice("worktree ".length);
      if (path && lines.includes(`branch refs/heads/${branch}`)) return path;
    }
    return null;
  }

  async prepareTicketBranch(branch: string): Promise<void> {
    if (await this.branchExists(branch)) {
      const at = await this.checkedOutAt(branch);
      if (at && realpathSync(at) === realpathSync(this.root)) {
        throw new Error(
          `${branch} is checked out in your own copy of the repo, and Cubicle never works in your copy. Switch it to another branch first (git switch ${this.baseBranch}), then try again.`,
        );
      }
      return;
    }
    if (this.hasRemote) {
      // Made on GitHub already (from the ticket tracker, say): build on what's there.
      const fetched = await exec("git", [...NO_HOOKS, "fetch", "--quiet", "origin", `refs/heads/${branch}:refs/remotes/origin/${branch}`], this.root, {}, this.limits.fetchMs).then(
        () => true,
        () => false,
      );
      if (fetched) {
        await exec("git", ["branch", branch, `origin/${branch}`], this.root);
        return;
      }
    }
    await exec("git", ["branch", branch, this.baseBranch], this.root);
  }

  async foldBranch(part: string, into: string, message: string): Promise<{ conflicts: string[] }> {
    // A checkout of its own, away from every desk and from your copy, removed again after.
    const path = join(this.root, ".cubicle", "fold");
    await exec("git", ["worktree", "remove", "--force", path], this.root).catch(() => undefined);
    await exec("git", ["worktree", "prune"], this.root).catch(() => undefined);
    await exec("git", [...NO_HOOKS, "worktree", "add", path, into], this.root);
    const fold = await checkDesk(path, this.root, this.rootCommonDir);
    try {
      if (!fold) throw new Error(`The fold checkout at ${path} isn't a git worktree of this repo, so Cubicle ran no git there.`);
      await deskGit(fold, "merge", "--no-ff", "-m", message, part);
      return { conflicts: [] };
    } catch (error) {
      if (!fold) throw error;
      const conflicts = await this.unmerged(fold);
      await deskGit(fold, "merge", "--abort").catch(() => undefined);
      if (conflicts.length === 0) throw error;
      return { conflicts };
    } finally {
      await exec("git", ["worktree", "remove", "--force", path], this.root).catch(() => undefined);
      await exec("git", ["worktree", "prune"], this.root).catch(() => undefined);
    }
  }

  githubPausedUntil(): number {
    return pausedUntil > Date.now() ? pausedUntil : 0;
  }

  /** A path inside the repo, or null if it would escape it. */
  private inside(path: string): string | null {
    if (!path || path.startsWith("/") || path.split(/[\\/]/).includes("..")) return null;
    return join(this.root, path);
  }

  async repoFile(path: string): Promise<string | null> {
    const full = this.inside(path);
    if (!full || !existsSync(full)) return null;
    try {
      return statSync(full).size <= 1024 * 1024 ? readFileSync(full, "utf8") : null;
    } catch {
      return null;
    }
  }

  async fileExists(path: string): Promise<boolean> {
    const full = this.inside(path.replace(/\/+$/, ""));
    return full !== null && existsSync(full);
  }

  async branchHead(branch: string): Promise<string> {
    return exec("git", ["rev-parse", branch], this.root);
  }

  async changedBetween(from: string, to: string): Promise<FileChange[]> {
    return parseNameStatus(await exec("git", ["diff", "--name-status", "-z", "-M", from, to], this.root));
  }

  async fileIds(ref: string, paths: string[]): Promise<Record<string, string | null>> {
    const ids: Record<string, string | null> = {};
    for (const path of paths) ids[path] = await exec("git", ["rev-parse", "--verify", "--quiet", `${ref}:${path}`], this.root).catch(() => null);
    return ids;
  }

  async diffFiles(from: string, to: string, paths: string[]): Promise<string> {
    const out = await exec("git", ["diff", "--stat", "--patch", from, to, "--", ...paths], this.root).catch(() => "");
    return out.length > 3000 ? `${out.slice(0, 2999)}…` : out;
  }

  async branchDiff(branch: string, maxChars: number): Promise<{ patch: string; cut: boolean }> {
    const out = await exec("git", ["diff", "--stat", "--patch", "-M", "--no-color", `${await this.compareBase()}...${branch}`], this.root).catch(() => "");
    return out.length > maxChars ? { patch: out.slice(0, maxChars), cut: true } : { patch: out, cut: false };
  }

  async branchSecrets(branch: string): Promise<SecretFinding[]> {
    const range = `${await this.compareBase()}..${branch}`;
    const scan = new PatchScan();
    await this.readGit(["log", "--no-merges", "--format=", ...SCAN_PATCH, "-M", range, "--"], (line) => scan.read(line));
    const found = scan.found;
    // git log shows no patch for a merge, and a key can come in while resolving one. Only what differs from every
    // parent is the branch's own: the rest came from main, or from a commit scanned above.
    const merges = await exec("git", [...SCAN_GIT, "rev-list", "--merges", "--parents", range, "--"], this.root);
    for (const [merge = "", ...parents] of merges.split("\n").filter(Boolean).map((l) => l.split(" "))) {
      const names = await exec("git", [...SCAN_GIT, "diff-tree", "-r", "-c", "--name-only", "--no-commit-id", "-z", merge], this.root);
      const files = names.split("\0").filter(Boolean);
      for (let i = 0; i < files.length; i += 200) {
        const perParent: SecretFinding[][] = [];
        for (const parent of parents) {
          const one = new PatchScan();
          await this.readGit(["--literal-pathspecs", "diff", ...SCAN_PATCH, "--no-renames", parent, merge, "--", ...files.slice(i, i + 200)], (line) => one.read(line));
          perParent.push(one.found);
        }
        const same = (a: SecretFinding) => (b: SecretFinding) => a.kind === b.kind && a.file === b.file && a.line === b.line;
        found.push(...(perParent[0] ?? []).filter((f) => perParent.every((p) => p.some(same(f))) && !found.some(same(f))));
      }
    }
    return found;
  }

  /**
   * Runs git in the repo and hands over its output line by line, however much
   * there is. Splits on \n alone: readline also splits on a lone \r, and the
   * rest of an added line would then lose its "+". Throws unless git finished.
   */
  private readGit(args: string[], onLine: (line: string) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn("git", [...SCAN_GIT, ...args], { cwd: this.root, stdio: ["ignore", "pipe", "pipe"] });
      let rest: string[] = []; // pieces of the line still coming: one line of a minified file can be many megabytes
      let stderr = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        const lines = chunk.split("\n");
        rest.push(lines.shift() ?? "");
        if (lines.length === 0) return;
        onLine(rest.join(""));
        rest = [lines.pop() ?? ""];
        lines.forEach(onLine);
      });
      child.stderr.on("data", (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-4000)));
      child.on("error", reject);
      child.on("close", (code) => {
        if (code !== 0) return reject(new CommandError(`git ${args[0]}`, stderr));
        if (rest.length > 0) onLine(rest.join(""));
        resolve();
      });
    });
  }

  async runInDesk(workerName: string, command: string, timeoutMs: number, options: { sandbox?: boolean } = {}): Promise<{ exitCode: number | null; output: string; noSandbox?: string }> {
    const cwd = this.deskPath(workerName);
    let shell = process.platform === "win32" ? { cmd: "cmd.exe", args: ["/d", "/s", "/c", command] } : { cmd: "/bin/sh", args: ["-c", command] };
    const group = process.platform !== "win32";
    const env: Record<string, string> = { ...this.commandEnv(), CI: "1", FORCE_COLOR: "0" };
    // With the sandbox on, the tests (agent-written code) write only in the desk and a temp folder of their own, and
    // reach no network. Where it can't start, they don't run: unsandboxed is what turning the sandbox off means.
    let tmp: string | null = null;
    if (options.sandbox) {
      const sandbox = testSandbox();
      if (!sandbox.ok) return { exitCode: null, output: "", noSandbox: sandbox.reason };
      const desk = realpathSync(cwd);
      tmp = mkdtempSync(join(realpathSync(tmpdir()), "cubicle-qa-"));
      shell = sandbox.wrap(command, { desk, tmp, secrets: [...secretPaths(), ...existingPaths(this.privatePaths(this.root))] });
      Object.assign(env, { TMPDIR: tmp, TMP: tmp, TEMP: tmp });
    }
    const cleanUp = () => {
      if (tmp) rmSync(tmp, { recursive: true, force: true, maxRetries: 2 });
    };
    return new Promise((resolve) => {
      let output = "";
      let settled = false;
      const keep = (chunk: Buffer) => (output = (output + chunk.toString()).slice(-6000));
      // Its own process group, so a timeout ends everything the tests started (servers, workers).
      const child = spawn(shell.cmd, shell.args, { cwd, detached: group, env, stdio: ["ignore", "pipe", "pipe"] });
      const kill = (signal: NodeJS.Signals) => {
        try {
          if (group && child.pid) process.kill(-child.pid, signal);
          else child.kill(signal);
        } catch {
          // Already gone.
        }
      };
      const done = (exitCode: number | null, extra = "") => {
        if (settled) return;
        settled = true;
        this.deskRuns.delete(abandon);
        // Whatever the tests left that ignored SIGTERM: it would go on writing in a desk someone else gets next.
        if (group) kill("SIGKILL");
        clearTimeout(timer);
        clearTimeout(hard);
        try {
          cleanUp();
        } catch {
          // A process the tests left may still hold a file there; temp is cleared by the OS in time.
        }
        resolve({ exitCode, output: `${output}${extra}`.trim().split("\n").slice(-40).join("\n") });
      };
      // Cubicle is closing. Never settles the run: the next start finds it unfinished and has QA report again.
      const abandon = () => {
        settled = true;
        kill("SIGKILL");
        clearTimeout(timer);
        clearTimeout(hard);
        try {
          cleanUp();
        } catch {
          // As above.
        }
      };
      this.deskRuns.add(abandon);
      child.stdout.on("data", keep);
      child.stderr.on("data", keep);
      let hard: ReturnType<typeof setTimeout> | undefined;
      const timer = setTimeout(() => {
        output += `\n(Stopped after ${Math.round(timeoutMs / 60_000)} minutes.)`;
        kill("SIGTERM");
        hard = setTimeout(() => kill("SIGKILL"), 5_000);
      }, timeoutMs);
      child.on("error", (error) => done(null, `\n${error.message}`));
      child.on("close", (code) => done(code));
      // A process the tests left running can hold the output open, so "close" may never come.
      child.on("exit", (code) => {
        kill("SIGTERM");
        setTimeout(() => done(code), 1_000);
      });
    });
  }

  async uncommitted(workerName: string, options: { untracked?: boolean } = {}): Promise<string[]> {
    const path = this.deskPath(workerName);
    const desk = await this.trustDesk(path, workerName);
    const out = await deskGit(desk, "status", "--porcelain", "-z", "--no-renames", `--untracked-files=${options.untracked === false ? "no" : "all"}`, "--ignore-submodules=all");
    // exec trims, so the first line may have lost its leading space: drop the status column by pattern.
    return out.split("\0").filter(Boolean).map((l) => l.replace(/^\s*\S{1,2}\s+/, ""));
  }

  async changedFiles(branch: string): Promise<FileChange[]> {
    const out = await exec("git", ["diff", "--name-status", "-z", "-M", `${await this.compareBase()}...${branch}`], this.root);
    return parseNameStatus(out);
  }
}

/**
 * `git diff --name-status -z -M` output → file changes. Renames have two paths:
 * from, then to. With -z the names are as they are: without it git puts a name
 * with an accent or a quote in quotes, and then no check on paths matches it.
 */
export function parseNameStatus(out: string): FileChange[] {
  const fields = out.split("\0");
  const changes: FileChange[] = [];
  for (let i = 0; i + 1 < fields.length; ) {
    const status = fields[i++]!;
    const path = fields[i++]!;
    if (/^[RC]/.test(status)) changes.push({ status, from: path, path: fields[i++] ?? path });
    else changes.push({ status, path });
  }
  return changes;
}

// A field we can't read is left out, never the whole check: a failure stays a failure.
const ghText = z.string().optional().catch(undefined);
// A check run has name, status, conclusion, detailsUrl; a commit status has context, state, description, targetUrl.
const ghCheck = z
  .object({ name: ghText, context: ghText, status: ghText, conclusion: ghText, state: ghText, description: ghText, targetUrl: ghText, detailsUrl: ghText })
  // An entry we can't read at all counts as failed, not as a check that passed.
  .catch({ state: "ERROR" });
const ghHealth = z
  .object({ reviewDecision: ghText, mergeable: ghText, statusCheckRollup: z.array(ghCheck).optional().catch(undefined) })
  .catch({});
type GhCheck = z.infer<typeof ghCheck>;

// parseHealth and parseChecks share these, so the two never disagree.
const failedCheck = (c: GhCheck) =>
  ["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(c.conclusion ?? "") ||
  ["FAILURE", "ERROR"].includes(c.state ?? "");
const runningCheck = (c: GhCheck) => (c.status !== undefined && c.status !== "COMPLETED") || c.state === "PENDING" || c.state === "EXPECTED";
const passedCheck = (c: GhCheck) => ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(c.conclusion ?? "") || c.state === "SUCCESS";
const checkName = (c: GhCheck) => c.name ?? c.context ?? "a check";

/** GitHub text read back to an agent: one line, clipped. Anyone who can add a check to the PR writes it. */
function oneLine(text: string | undefined, max: number): string {
  const line = (text ?? "").replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** `gh pr view --json statusCheckRollup` → each check's name, state, GitHub's description and link. */
export function parseChecks(json: unknown): PrCheck[] {
  return (ghHealth.parse(json).statusCheckRollup ?? []).map((c) => {
    const failed = failedCheck(c);
    const outside = failed ? checkOutsideReason(c) : null;
    const url = c.targetUrl ?? c.detailsUrl;
    return {
      name: oneLine(checkName(c), 100) || "a check",
      // Anything unknown counts as pending, as in parseHealth.
      state: failed ? "failing" : runningCheck(c) ? "pending" : passedCheck(c) ? "passing" : "pending",
      description: oneLine(c.description, 300) || null,
      url: url && /^https:\/\//.test(url) ? oneLine(url, 300) : null,
      outside,
    };
  });
}

/** `gh pr view --json reviewDecision,mergeable,statusCheckRollup` → PR health. */
export function parseHealth(json: unknown): PullRequestHealth {
  const data = ghHealth.parse(json);
  const review =
    data.reviewDecision === "APPROVED"
      ? "approved"
      : data.reviewDecision === "CHANGES_REQUESTED"
        ? "changes_requested"
        : data.reviewDecision === "REVIEW_REQUIRED"
          ? "pending"
          : "none";
  const all = data.statusCheckRollup ?? [];
  // A check that failed outside the code counts as not run: the others decide.
  const outside: NonNullable<PullRequestHealth["outside"]> = [];
  const checks = all.filter((c) => {
    const reason = failedCheck(c) ? checkOutsideReason(c) : null;
    if (reason) outside.push({ name: checkName(c), reason });
    return !reason;
  });
  const failing = checks.filter(failedCheck).map(checkName);
  return {
    review,
    checks: checks.length === 0 ? "none" : failing.length > 0 ? "failing" : checks.some(runningCheck) ? "pending" : "passing",
    failing: [...new Set(failing)],
    ...(outside.length > 0 ? { outside } : {}),
    conflicts: data.mergeable === "CONFLICTING",
  };
}

/** "owner/repo" from a GitHub remote URL (https, ssh or scp-style), or null. */
export function githubRepoPath(remote: string): string | null {
  const match = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(remote.trim());
  return match ? `${match[1]}/${match[2]}` : null;
}

export function parsePrUrl(url: string): { owner: string; repo: string; number: number } | null {
  const m = /github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/.exec(url);
  return m ? { owner: m[1]!, repo: m[2]!, number: Number(m[3]) } : null;
}

interface GitHubUser {
  login?: string;
  type?: string;
}
interface GitHubNote {
  id?: number;
  user?: GitHubUser | null;
  body?: string | null;
  state?: string;
  path?: string;
  line?: number | null;
  original_line?: number | null;
}

/** GitHub's REST responses (reviews, line comments, general comments) → ReviewItems. */
export function parseFeedback(reviews: unknown, inline: unknown, comments: unknown): ReviewItem[] {
  const list = (value: unknown) => (Array.isArray(value) ? (value as GitHubNote[]) : []);
  const who = (n: GitHubNote) => ({
    author: (n.user?.login ?? "someone").replace(/\[bot\]$/, ""),
    bot: n.user?.type === "Bot" || /\[bot\]$/.test(n.user?.login ?? ""),
  });
  return [
    ...list(reviews).map((n): ReviewItem => ({ id: `review-${n.id}`, kind: "review", state: n.state, body: n.body ?? "", ...who(n) })),
    ...list(inline).map(
      (n): ReviewItem => ({
        id: `line-${n.id}`,
        kind: "inline",
        body: n.body ?? "",
        path: n.path,
        line: n.line ?? n.original_line ?? undefined,
        ...who(n),
      }),
    ),
    ...list(comments).map((n): ReviewItem => ({ id: `comment-${n.id}`, kind: "comment", body: n.body ?? "", ...who(n) })),
  ];
}

/** The id of the first comment (GitHub's REST list of issue comments) whose body has `marker` in it, or null. */
export function commentWith(comments: unknown, marker: string): number | null {
  if (!Array.isArray(comments)) return null;
  const found = (comments as GitHubNote[]).find((c) => typeof c.id === "number" && (c.body ?? "").includes(marker));
  return found?.id ?? null;
}

export function prNumber(url: string): number | null {
  const match = /\/pull\/(\d+)/.exec(url);
  return match ? Number(match[1]) : null;
}

const ISSUE_FIELDS = "number,title,body,labels,url";

/** gh's issue JSON, checked field by field: anything malformed is left out. */
export function parseIssues(json: string): Issue[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(raw)) return null;
  return raw.flatMap((r: Record<string, unknown>) => {
    if (typeof r.number !== "number" || typeof r.title !== "string" || typeof r.url !== "string") return [];
    const labels = Array.isArray(r.labels) ? r.labels.flatMap((l: { name?: unknown }) => (typeof l?.name === "string" ? [l.name] : [])) : [];
    return [{ number: r.number, title: r.title, body: typeof r.body === "string" ? r.body : "", labels, url: r.url }];
  });
}

/** Ignored files nobody minds losing: dependencies and build output, made again on demand. */
const GENERATED = /^(node_modules|dist|build|out|coverage|\.next|\.nuxt|\.turbo|\.cache|target|__pycache__|\.venv|venv|\.pytest_cache)(\/|$)/;

