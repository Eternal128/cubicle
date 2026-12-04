// What Cubicle does with a pull request's health: when it's ready for the
// human to merge, and what to tell the author when CI fails or it conflicts
// with the base branch. Pure, so it's unit-tested.
import type { PrStatus, Task } from "../../shared/types.js";
import type { PullRequestHealth } from "../workspace/types.js";

/** What GitHub says about a failed check. Only commit statuses (`context`) come with a description. */
export interface FailedCheck {
  context?: string;
  description?: string;
  targetUrl?: string;
}

// Any of these in the text means the code may be at fault, whatever else it says.
// A build that ran out of time may be the code's fault too.
const CODE_WORDS = /\b(tests?|specs?|assert\w*|should|expected|fail(s|ed|ure|ing)?|errors?|bundle|size|coverage|timed? ?out|duration|time limit)\b/i;
const HIT = "(exceeded|reached|exhausted|hit)";
const limitHit = (noun: string) => new RegExp(`\\b${noun}\\b.{0,20}\\b${HIT}\\b|\\b${HIT}\\b.{0,30}\\b${noun}\\b`, "i");
const skippedOrCancelled = /^((the )?(deployment|build|check|analysis|run) )?(was |has been )?(cancell?ed|skipped)\b/i;

const OUTSIDE: [RegExp, string][] = [
  [/resource is limited|api-deployments-free-per-day/i, "the service's deploy limit was reached"],
  // gh leaves a status's description out, so Vercel's limit shows only in its link: ?upgradeToPro=build-rate-limit.
  [/[?&]upgradeToPro=[\w-]*(rate-limit|deployments?-per-day|free-per-day)\b/i, "the service's deploy limit was reached"],
  [limitHit("deploy(ment)?s? limit"), "the service's deploy limit was reached"],
  [limitHit("rate[ -]?limit"), "the service's rate limit was hit"],
  [/\brate[ -]limited\b|\btoo many requests\b/i, "the service's rate limit was hit"],
  [limitHit("(quota|(usage|plan|spending) limit)"), "the service's quota or plan limit was reached"],
];

/**
 * Why a failed check is outside the code, or null when it's the code's to fix.
 * Unsure means the code's, so a real failure is never hidden. Check runs
 * (GitHub Actions jobs among them) carry no explanation, so they always are:
 * even a cancelled one, since a job that ran out of time reads the same.
 */
export function checkOutsideReason(check: FailedCheck): string | null {
  if (check.context === undefined) return null;
  const text = check.description?.trim() ?? "";
  if (CODE_WORDS.test(text)) return null;
  const skipped = skippedOrCancelled.exec(text)?.[5];
  if (skipped) return `the service ${skipped.toLowerCase() === "skipped" ? "skipped" : "cancelled"} the check`;
  const said = `${text} ${check.targetUrl ?? ""}`;
  return OUTSIDE.find(([pattern]) => pattern.test(said))?.[1] ?? null;
}

export function withReadiness(health: PullRequestHealth): PrStatus {
  const ready =
    !health.conflicts &&
    (health.checks === "passing" || health.checks === "none") &&
    (health.review === "approved" || health.review === "none");
  return { ...health, failing: [...health.failing], ready };
}

export function samePr(a: PrStatus | undefined, b: PrStatus): boolean {
  return (
    !!a &&
    a.review === b.review &&
    a.checks === b.checks &&
    a.conflicts === b.conflicts &&
    a.ready === b.ready &&
    a.failing.join("|") === b.failing.join("|") &&
    JSON.stringify(a.outside ?? []) === JSON.stringify(b.outside ?? [])
  );
}

/** What went newly wrong since the last check: each problem goes back to the author once. */
export function newProblems(before: PrStatus | undefined, now: PrStatus): ("checks" | "conflicts")[] {
  const problems: ("checks" | "conflicts")[] = [];
  if (now.conflicts && !before?.conflicts) problems.push("conflicts");
  if (now.checks === "failing" && before?.checks !== "failing") problems.push("checks");
  return problems;
}

type TaskRef = Pick<Task, "id" | "title" | "branch" | "prUrl">;

const prName = (task: TaskRef) => {
  const n = /\/pull\/(\d+)/.exec(task.prUrl ?? "")?.[1];
  return n ? `PR #${n}` : "your pull request";
};

export function checksNotice(task: TaskRef, failing: string[]): string {
  return [
    `CI is failing on ${prName(task)} for ${task.id} "${task.title}": ${failing.length > 0 ? failing.join(", ") : "a check"}.`,
    "",
    `Your branch ${task.branch} is checked out in your worktree and up to date.`,
    "1. Call get_pr_checks first. It lists each check on your PR with its state and GitHub's description, so you see what failed and why without gh.",
    "2. If it's a failure in your code, run the same checks locally (the project's tests, type check, linter and build) and find what fails.",
    "3. Fix it, run them again, and commit (no AI attribution lines).",
    "4. open_pull_request again to push the fix to the same PR.",
  ].join("\n");
}

export function conflictsNotice(task: TaskRef, conflicts: string[], base: string): string {
  if (conflicts.length === 0) {
    return [
      `${prName(task)} for ${task.id} "${task.title}" had merge conflicts with ${base}. Cubicle merged ${base} into your branch and it went cleanly.`,
      "Run the tests to make sure everything still works, fix anything that broke and commit, then open_pull_request again to push it.",
    ].join("\n");
  }
  return [
    `${prName(task)} for ${task.id} "${task.title}" has merge conflicts with ${base}. Cubicle merged ${base} into your branch; these files have conflict markers:`,
    ...conflicts.map((f) => `- ${f}`),
    "",
    "1. Open each file, keep the right version of each conflicting part (often both changes, combined), and remove the <<<<<<<, ======= and >>>>>>> lines.",
    "2. git add the files, then git commit (no message flag needed: git has one ready). No AI attribution lines.",
    "3. Run the tests, then open_pull_request again to push the fix.",
  ].join("\n");
}
