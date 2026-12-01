// An in-memory Workspace for --demo and tests: no git, no network. Branches
// are just names, commits are strings, and PRs get fake numbers. A PR can be
// set to "merge" after a delay so the demo reaches Done on its own.
import type { Desk, PullRequest, PullRequestState, Workspace } from "./types.js";

export class MemoryWorkspace implements Workspace {
  readonly name = "memory";
  readonly desks = new Map<string, Desk>();
  readonly commits = new Map<string, string[]>();
  readonly pullRequests = new Map<string, { branch: string; title: string; body: string; state: PullRequestState }>();
  private nextPr = 1;

  constructor(
    readonly root = "/demo/acme-store",
    readonly repoName = "acme-store",
    private readonly options: { autoMergeMs?: number; hasRemote?: boolean } = {},
  ) {}

  async createDesk(workerName: string, branch: string): Promise<Desk> {
    const desk = { path: `${this.root}/.cubicle/desks/${workerName.toLowerCase()}`, branch };
    this.desks.set(workerName, desk);
    if (!this.commits.has(branch)) this.commits.set(branch, []);
    return desk;
  }

  async removeDesk(workerName: string): Promise<void> {
    this.desks.delete(workerName);
  }

  async lobbyPath(workerName: string): Promise<string> {
    return `${this.root}/.cubicle/lobby/${workerName.toLowerCase()}`;
  }

  /** Test and demo helper: records a commit on a branch. */
  commit(branch: string, message: string) {
    this.commits.set(branch, [...(this.commits.get(branch) ?? []), message]);
  }

  async branchCommits(branch: string): Promise<string[]> {
    return [...(this.commits.get(branch) ?? [])].reverse();
  }

  async openPullRequest(branch: string, title: string, body: string): Promise<PullRequest | null> {
    if (this.options.hasRemote === false) return null;
    const existing = [...this.pullRequests].find(([, pr]) => pr.branch === branch && pr.state === "open");
    if (existing) return { url: existing[0], number: Number(existing[0].split("/").pop()) };
    const number = this.nextPr++;
    const url = `https://github.com/you/${this.repoName}/pull/${number}`;
    this.pullRequests.set(url, { branch, title, body, state: "open" });
    if (this.options.autoMergeMs !== undefined) {
      // In Node, don't keep the process alive just for a pretend merge. (Browsers return a number.)
      const timer: unknown = setTimeout(() => this.merge(url), this.options.autoMergeMs);
      (timer as { unref?: () => void }).unref?.();
    }
    return { url, number };
  }

  merge(url: string) {
    const pr = this.pullRequests.get(url);
    if (pr) pr.state = "merged";
  }

  async pullRequestState(url: string): Promise<PullRequestState> {
    return this.pullRequests.get(url)?.state ?? "closed";
  }
}
