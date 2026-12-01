// An in-memory Workspace for --demo and tests: no git, no network. Branches
// are just names, commits are strings, and PRs get fake numbers. A PR can be
// set to "merge" after a delay so the demo reaches Done on its own, and the
// demo's pretend reviewer can leave a comment on the first PR, which then
// merges only after the author pushes a fix.
import type { Issue } from "../../shared/types.js";
import type { Desk, FileChange, PullRequest, PullRequestHealth, PullRequestState, ReviewItem, Workspace } from "./types.js";

interface MemoryPullRequest {
  branch: string;
  title: string;
  body: string;
  state: PullRequestState;
  feedback: ReviewItem[];
  /** Waiting for the author to push a fix before it can merge. */
  awaitingFix: boolean;
  health: PullRequestHealth;
}

export interface MemoryWorkspaceOptions {
  autoMergeMs?: number;
  hasRemote?: boolean;
  /** Demo: a reviewer comments on the first PR this long after it opens. */
  reviewFirstPrMs?: number;
}

/** The pretend repo's open issues. */
export const DEMO_ISSUES: Omit<Issue, "url">[] = [
  {
    number: 14,
    title: "Cart total shows NaN when the cart is empty",
    body: "Steps: open the cart with nothing in it. The total says \"$NaN\". It should say $0.00.",
    labels: ["bug"],
  },
  {
    number: 11,
    title: "Add a Back to top button on long product lists",
    body: "On phones the product list gets long. A small button to jump back up would help.",
    labels: ["enhancement", "good first issue"],
  },
  {
    number: 9,
    title: "Product cards are hard to read in dark mode",
    body: "Grey text on a dark grey card. Needs more contrast.",
    labels: ["bug", "design"],
  },
];

/** What the demo's pretend reviewer says. */
export const DEMO_REVIEW_COMMENT = "Nice work! Could you add a test for the empty case too? Everything else looks good.";

const later = (ms: number, fn: () => void) => {
  // In Node, don't keep the process alive just for pretend events. (Browsers return a number.)
  const timer: unknown = setTimeout(fn, ms);
  (timer as { unref?: () => void }).unref?.();
};

export class MemoryWorkspace implements Workspace {
  readonly name = "memory";
  readonly baseBranch = "main";
  readonly desks = new Map<string, Desk>();
  readonly commits = new Map<string, string[]>();
  readonly pullRequests = new Map<string, MemoryPullRequest>();
  private nextPr = 1;
  private nextNote = 1;

  constructor(
    readonly root = "/demo/acme-store",
    readonly repoName = "acme-store",
    private readonly options: MemoryWorkspaceOptions = {},
  ) {}

  async createDesk(workerName: string, branch: string): Promise<Desk> {
    const desk = { path: `${this.root}/.cubicle/desks/${workerName.toLowerCase()}`, branch };
    this.desks.set(workerName, desk);
    if (!this.commits.has(branch)) this.commits.set(branch, []);
    return desk;
  }

  /** Test and demo helper: the pretend repo's open issues (null: not on GitHub). */
  issues: Issue[] | null = DEMO_ISSUES.map((i) => ({ ...i, url: `https://github.com/you/${this.repoName}/issues/${i.number}` }));

  async listIssues(): Promise<Issue[] | null> {
    return this.issues ? this.issues.map((i) => ({ ...i })) : null;
  }

  async issue(number: number): Promise<Issue | null> {
    return this.issues?.find((i) => i.number === number) ?? null;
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
    if (existing) {
      const [url, pr] = existing;
      // The author pushed again: if a fix was pending, it can merge now.
      pr.health = { ...pr.health, checks: "passing", failing: [], conflicts: false };
      if (pr.awaitingFix) {
        pr.awaitingFix = false;
        pr.health.review = "approved";
        this.scheduleMerge(url);
      }
      return { url, number: Number(url.split("/").pop()) };
    }

    const number = this.nextPr++;
    const url = `https://github.com/you/${this.repoName}/pull/${number}`;
    const reviewed = number === 1 && this.options.reviewFirstPrMs !== undefined;
    this.pullRequests.set(url, {
      branch,
      title,
      body,
      state: "open",
      feedback: [],
      awaitingFix: reviewed,
      health: { review: reviewed ? "pending" : "approved", checks: "passing", failing: [], conflicts: false },
    });
    if (reviewed) {
      later(this.options.reviewFirstPrMs!, () =>
        this.addFeedback(url, { author: "reviewer", bot: false, kind: "inline", body: DEMO_REVIEW_COMMENT, path: "tests", line: 1 }),
      );
    } else {
      this.scheduleMerge(url);
    }
    return { url, number };
  }

  private scheduleMerge(url: string) {
    if (this.options.autoMergeMs !== undefined) later(this.options.autoMergeMs, () => this.merge(url));
  }

  /** Test and demo helper: a reviewer leaves feedback. */
  addFeedback(url: string, item: Omit<ReviewItem, "id">): ReviewItem {
    const full = { ...item, id: `note-${this.nextNote++}` };
    this.pullRequests.get(url)?.feedback.push(full);
    return full;
  }

  merge(url: string) {
    const pr = this.pullRequests.get(url);
    if (pr) pr.state = "merged";
  }

  async pullRequestState(url: string): Promise<PullRequestState> {
    return this.pullRequests.get(url)?.state ?? "closed";
  }

  async pullRequestFeedback(url: string): Promise<ReviewItem[]> {
    return [...(this.pullRequests.get(url)?.feedback ?? [])];
  }

  /** Test and demo helper: GitHub reports new checks or conflicts on a PR. */
  setHealth(url: string, health: Partial<PullRequestHealth>) {
    const pr = this.pullRequests.get(url);
    if (pr) pr.health = { ...pr.health, ...health };
  }

  async pullRequestHealth(url: string): Promise<PullRequestHealth> {
    const pr = this.pullRequests.get(url);
    return pr ? { ...pr.health, failing: [...pr.health.failing] } : { review: "none", checks: "none", failing: [], conflicts: false };
  }

  /** Conflicting files the next mergeBase reports, per worker (tests). */
  readonly conflictsOnMerge = new Map<string, string[]>();

  async mergeBase(workerName: string): Promise<{ conflicts: string[] }> {
    const conflicts = this.conflictsOnMerge.get(workerName) ?? [];
    this.conflictsOnMerge.delete(workerName);
    const desk = this.desks.get(workerName);
    if (desk && conflicts.length === 0) this.commit(desk.branch, "Merge the base branch");
    return { conflicts };
  }

  githubPausedUntil(): number {
    return 0;
  }

  /** Test and demo helpers: the pretend repo's files, and what each branch changes. */
  readonly files = new Map<string, string>();
  readonly branchChanges = new Map<string, FileChange[]>();

  async repoFile(path: string): Promise<string | null> {
    return this.files.get(path) ?? null;
  }

  async fileExists(path: string): Promise<boolean> {
    // The demo repo is pretend: any sensible path exists unless a test says otherwise.
    return this.files.size === 0 ? !path.startsWith("/") && !path.includes("..") : this.files.has(path);
  }

  async changedFiles(branch: string): Promise<FileChange[]> {
    return [...(this.branchChanges.get(branch) ?? [])];
  }

  async replyToPullRequest(url: string, body: string): Promise<void> {
    this.addFeedback(url, { author: "you", bot: false, kind: "comment", body });
  }
}
