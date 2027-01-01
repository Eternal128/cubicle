// The Workspace port: everything Cubicle does with git and GitHub, behind one
// interface. The real adapter uses git worktrees and the gh CLI; the demo
// adapter keeps it all in memory.
import type { Issue, PrStatus } from "../../shared/types.js";
import type { SecretFinding } from "../core/secret-scan.js";

export interface Desk {
  /** Absolute path the worker runs in. */
  path: string;
  branch: string;
  /** Set when a different branch's desk was cleared first and it had uncommitted work: where Cubicle saved it. */
  saved?: string;
}

export type PullRequestState = "open" | "merged" | "closed";

/** A file change between the base branch and a task's branch. */
export interface FileChange {
  /** A added, M modified, D deleted, R renamed (git's letters; renames carry a similarity, like R087). */
  status: string;
  path: string;
  /** For renames: where it was before. */
  from?: string;
}

/** What GitHub says about an open PR. Cubicle decides from this whether it's ready. */
export type PullRequestHealth = Omit<PrStatus, "ready">;

/** One CI check on a PR. The description is GitHub's own words (a status context has one; a check run usually doesn't). */
export interface PrCheck {
  name: string;
  state: "pending" | "passing" | "failing";
  description: string | null;
  /** Where GitHub links the check: its run's log, or the service's page. */
  url: string | null;
  /** A failure that looks like it's outside the code (a quota, a missing secret): why, or null. */
  outside: string | null;
}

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
  /** The branch work starts from and PRs go into. */
  readonly baseBranch: string;

  /**
   * Creates (or reuses) a worker's worktree on `branch`. A new branch starts
   * from `from`: the base branch unless said otherwise (a ticket's part starts
   * from the ticket's branch).
   */
  createDesk(workerName: string, branch: string, from?: string): Promise<Desk>;
  /** Open issues on GitHub, newest first, or null when the repo isn't on GitHub (or gh can't read it). */
  listIssues(): Promise<Issue[] | null>;
  /** One issue, or null if there's no such open issue. */
  issue(number: number): Promise<Issue | null>;

  /**
   * Removes a worker's worktree. Keeps the branch, and saves any uncommitted
   * changes first: returns where they went, or null if there were none.
   * Throws (and keeps the desk) if they can't be saved.
   */
  removeDesk(workerName: string): Promise<string | null>;

  /**
   * Lets go of a desk's branch without removing the desk: its HEAD is
   * detached on the same commit, so the files and any uncommitted changes
   * stay, and another desk can now check that branch out. For a desk that
   * must stay (its agent is mid-turn there) while someone else takes the
   * branch. Does nothing if there's no desk.
   */
  freeBranch(workerName: string): Promise<void>;

  /**
   * An empty folder a worker runs in when it has no task (e.g. to answer a
   * message), so it can never edit the repo itself.
   */
  lobbyPath(workerName: string): Promise<string>;

  /** Commit messages on the branch that aren't on `from` (the base branch unless said otherwise). */
  branchCommits(branch: string, from?: string): Promise<string[]>;

  /**
   * Gets a ticket's branch ready: kept if it exists, taken from GitHub if it's
   * there, else made from the base branch. Throws a sentence the human can act
   * on if it can't be used (it's checked out in their own copy, say).
   */
  prepareTicketBranch(branch: string): Promise<void>;

  /**
   * Folds a finished part into its ticket's branch with a merge commit, away
   * from every desk. On conflicts nothing changes, and the conflicting files
   * are returned.
   */
  foldBranch(part: string, into: string, message: string): Promise<{ conflicts: string[] }>;

  /**
   * Merges a ticket's branch into a worker's desk (their part), so they can
   * resolve conflicts with work already folded in. Returns the files left with
   * conflict markers.
   */
  mergeTicket(workerName: string, ticketBranch: string): Promise<{ conflicts: string[] }>;

  /**
   * Pushes the branch and opens a PR. Returns null when the repo has no
   * GitHub remote: the branch is then left ready for local review.
   * With `tip`, pushes exactly that commit to the branch, so a commit made
   * after the checks can't ride along.
   */
  openPullRequest(branch: string, title: string, body: string, tip?: string): Promise<PullRequest | null>;

  pullRequestState(url: string): Promise<PullRequestState>;

  /** Every review, line comment and general comment on the PR so far. */
  pullRequestFeedback(url: string): Promise<ReviewItem[]>;

  /** Posts a comment on the PR (an agent replying to review feedback). */
  replyToPullRequest(url: string, body: string): Promise<void>;

  /**
   * Posts a comment on the PR, or edits the one that already has `marker` in
   * it, so the PR carries one copy that stays up to date (the checks' evidence).
   * `body` must contain `marker`.
   */
  upsertPullRequestComment(url: string, marker: string, body: string): Promise<void>;

  /** Review decision, CI checks and merge conflicts for an open PR. */
  pullRequestHealth(url: string): Promise<PullRequestHealth>;

  /** Every CI check on the PR, one by one: what the builder reads to see what failed and why. */
  pullRequestChecks(url: string): Promise<PrCheck[]>;

  /**
   * Merges the latest base branch into a worker's desk, so they can resolve
   * conflicts there. Returns the files left with conflict markers (none means
   * it merged cleanly and only needs pushing).
   */
  mergeBase(workerName: string): Promise<{ conflicts: string[] }>;

  /** When GitHub asked us to slow down: don't poll it before this time (ms since epoch; 0 = any time). */
  githubPausedUntil(): number;

  /** A file in the repo (on the base branch), or null if there isn't one. For quoting AGENTS.md and the like. */
  repoFile(path: string): Promise<string | null>;

  /** Whether a repo-relative path exists (on the base branch). */
  fileExists(path: string): Promise<boolean>;

  /** What a branch changes compared with the base branch, renames detected. */
  changedFiles(branch: string): Promise<FileChange[]>;

  /** The branch's latest commit (an id to compare against later). */
  branchHead(branch: string): Promise<string>;

  /** What changed between two commits, renames detected (QA's commits, say). */
  changedBetween(from: string, to: string): Promise<FileChange[]>;

  /** Git's object id for each file at a commit or branch; null where the file doesn't exist. */
  fileIds(ref: string, paths: string[]): Promise<Record<string, string | null>>;

  /** The diff of some files between two commits or branches, for quoting in a refusal. */
  diffFiles(from: string, to: string, paths: string[]): Promise<string>;

  /**
   * The whole change a branch makes against the base branch, as a patch, cut
   * at `maxChars`: what the reviewer reads. Returns whether it was cut.
   */
  branchDiff(branch: string, maxChars: number): Promise<{ patch: string; cut: boolean }>;
  /**
   * Credentials any commit on the branch adds (base..branch, merges and files
   * git calls binary included): what pushing it would publish. Throws if the
   * history can't be read to the end, so nothing unscanned is pushed.
   */
  branchSecrets(branch: string): Promise<SecretFinding[]>;

  /**
   * Runs a command in a worker's desk and reports how it went: Cubicle's own
   * check of QA's work. The output is cut to its last lines. `sandbox`: in the
   * OS sandbox (writes only in the desk and a temp folder of its own, no
   * network). Where no sandbox can start it runs nothing and says why in
   * `noSandbox`: that's this machine, not the branch, so it isn't a failed run.
   */
  runInDesk(workerName: string, command: string, timeoutMs: number, options?: { sandbox?: boolean }): Promise<{ exitCode: number | null; output: string; noSandbox?: string }>;
  /**
   * Cubicle is closing: ends every runInDesk command still going, and what it
   * started. Those runs never resolve, so none is recorded as a failed one.
   */
  close(): void;
  /** Files in a worker's desk that aren't committed (changed, deleted or new). `untracked: false` leaves out new files git doesn't track. */
  uncommitted(workerName: string, options?: { untracked?: boolean }): Promise<string[]>;
}
