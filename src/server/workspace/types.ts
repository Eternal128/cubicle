// The Workspace port: everything Cubicle does with git and GitHub, behind one
// interface. The real adapter uses git worktrees and the gh CLI; the demo
// adapter keeps it all in memory.

export interface Desk {
  /** Absolute path the worker runs in. */
  path: string;
  branch: string;
}

export type PullRequestState = "open" | "merged" | "closed";

/** One piece of review feedback on a pull request. */
export interface ReviewItem {
  /** Stable id from GitHub, so each item is handled once. */
  id: string;
  author: string;
  /** True for bots like CodeRabbit. */
  bot: boolean;
  /** A review (approve / request changes / comment), a comment on a line, or a general comment. */
  kind: "review" | "inline" | "comment";
  /** For reviews: APPROVED, CHANGES_REQUESTED or COMMENTED. */
  state?: string;
  body: string;
  path?: string;
  line?: number;
}

export interface PullRequest {
  url: string;
  number: number | null;
  /**
   * True when the branch was pushed but the PR couldn't be opened for you
   * (no signed-in gh): `url` is GitHub's "open a pull request" page.
   */
  manual?: boolean;
}

export interface Workspace {
  readonly name: string;
  /** Absolute path of the repo itself (the lead works here, read-only). */
  readonly root: string;
  readonly repoName: string;

  /** Creates (or reuses) a worker's worktree on `branch`, starting from the base branch. */
  createDesk(workerName: string, branch: string): Promise<Desk>;
  /** Removes a worker's worktree. Keeps the branch. */
  removeDesk(workerName: string): Promise<void>;

  /**
   * An empty folder a worker runs in when it has no task (e.g. to answer a
   * message), so it can never edit the repo itself.
   */
  lobbyPath(workerName: string): Promise<string>;

  /** Commit messages on the branch that aren't on the base branch. */
  branchCommits(branch: string): Promise<string[]>;

  /**
   * Pushes the branch and opens a PR. Returns null when the repo has no
   * GitHub remote: the branch is then left ready for local review.
   */
  openPullRequest(branch: string, title: string, body: string): Promise<PullRequest | null>;

  pullRequestState(url: string): Promise<PullRequestState>;

  /** Every review, line comment and general comment on the PR so far. */
  pullRequestFeedback(url: string): Promise<ReviewItem[]>;

  /** Posts a comment on the PR (an agent replying to review feedback). */
  replyToPullRequest(url: string, body: string): Promise<void>;
}
