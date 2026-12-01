// The real Workspace: one git worktree per worker under .cubicle/desks/, and
// the gh CLI for pull requests. Every command runs with an argument list,
// never through a shell, so task titles can't inject anything.
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import type { Desk, PullRequest, PullRequestState, Workspace } from "./types.js";

const run = promisify(execFile);

export class CommandError extends Error {
  constructor(
    readonly command: string,
    readonly stderr: string,
  ) {
    super(`${command} failed: ${stderr.trim().split("\n").slice(-3).join(" ") || "no output"}`);
  }
}

async function exec(cmd: string, args: string[], cwd: string): Promise<string> {
  try {
    const { stdout } = await run(cmd, args, { cwd, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
    return stdout.trim();
  } catch (error) {
    const e = error as { stderr?: string; message: string };
    throw new CommandError(`${cmd} ${args[0] ?? ""}`, e.stderr ?? e.message);
  }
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
  ) {}

  /** Opens the repo containing `dir`. Throws a readable error if it isn't one. */
  static async open(dir: string, baseBranch?: string): Promise<GitWorkspace> {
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
    const hasGh = await exec("gh", ["auth", "status"], root).then(
      () => true,
      () => false,
    );
    const workspace = new GitWorkspace(root, basename(root), baseBranch ?? head, hasRemote, originUrl, hasGh);
    workspace.hideCubicleDir();
    return workspace;
  }

  /** Keeps .cubicle/ out of `git status` without touching the repo's .gitignore. */
  private hideCubicleDir() {
    const exclude = join(this.root, ".git", "info", "exclude");
    if (!existsSync(join(this.root, ".git"))) return; // a worktree or submodule: leave it
    mkdirSync(join(this.root, ".git", "info"), { recursive: true });
    const current = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
    if (!current.split("\n").includes(".cubicle/")) appendFileSync(exclude, `${current.endsWith("\n") || !current ? "" : "\n"}.cubicle/\n`);
  }

  deskPath(workerName: string): string {
    return join(this.root, ".cubicle", "desks", workerName.toLowerCase());
  }

  private async branchExists(branch: string): Promise<boolean> {
    try {
      await exec("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], this.root);
      return true;
    } catch {
      return false;
    }
  }

  async createDesk(workerName: string, branch: string): Promise<Desk> {
    const path = this.deskPath(workerName);
    if (existsSync(path)) {
      const current = await exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], path).catch(() => null);
      if (current === branch) return { path, branch };
      await this.removeDesk(workerName);
    }
    mkdirSync(join(this.root, ".cubicle", "desks"), { recursive: true });
    const args = (await this.branchExists(branch))
      ? ["worktree", "add", path, branch]
      : ["worktree", "add", "-b", branch, path, this.baseBranch];
    await exec("git", args, this.root);
    return { path, branch };
  }

  async removeDesk(workerName: string): Promise<void> {
    const path = this.deskPath(workerName);
    if (existsSync(path)) await exec("git", ["worktree", "remove", "--force", path], this.root).catch(() => undefined);
    await exec("git", ["worktree", "prune"], this.root).catch(() => undefined);
  }

  async lobbyPath(workerName: string): Promise<string> {
    const path = join(this.root, ".cubicle", "lobby", workerName.toLowerCase());
    mkdirSync(path, { recursive: true });
    return path;
  }

  async branchCommits(branch: string): Promise<string[]> {
    const out = await exec("git", ["log", `${this.baseBranch}..${branch}`, "--format=%B%x00"], this.root);
    return out
      .split("\0")
      .map((m) => m.trim())
      .filter(Boolean);
  }

  async openPullRequest(branch: string, title: string, body: string): Promise<PullRequest | null> {
    if (!this.hasRemote) return null;
    await exec("git", ["push", "--set-upstream", "origin", `${branch}:${branch}`], this.root);
    if (!this.hasGh) {
      // Pushed, but no signed-in gh to open the PR: hand back GitHub's own "open a PR" page.
      const slug = this.originUrl ? githubRepoPath(this.originUrl) : null;
      if (!slug) return null;
      return { url: `https://github.com/${slug}/compare/${this.baseBranch}...${branch}?expand=1`, number: null, manual: true };
    }
    try {
      const url = await exec(
        "gh",
        ["pr", "create", "--head", branch, "--base", this.baseBranch, "--title", title, "--body", body],
        this.root,
      );
      return { url: url.split("\n").pop() ?? url, number: prNumber(url) };
    } catch (error) {
      // Already open (a retry after a push fix): return the existing PR.
      if (error instanceof CommandError && /already exists/i.test(error.stderr)) {
        const url = await exec("gh", ["pr", "view", branch, "--json", "url", "--jq", ".url"], this.root);
        return { url, number: prNumber(url) };
      }
      throw error;
    }
  }

  async pullRequestState(url: string): Promise<PullRequestState> {
    const state = await exec("gh", ["pr", "view", url, "--json", "state", "--jq", ".state"], this.root);
    return state === "MERGED" ? "merged" : state === "CLOSED" ? "closed" : "open";
  }
}

/** "owner/repo" from a GitHub remote URL (https, ssh or scp-style), or null. */
export function githubRepoPath(remote: string): string | null {
  const match = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(remote.trim());
  return match ? `${match[1]}/${match[2]}` : null;
}

export function prNumber(url: string): number | null {
  const match = /\/pull\/(\d+)/.exec(url);
  return match ? Number(match[1]) : null;
}
