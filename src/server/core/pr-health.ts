// What Cubicle does with a pull request's health: when it's ready for the
// human to merge, and what to tell the author when CI fails or it conflicts
// with the base branch. Pure, so it's unit-tested.
import type { PrStatus, Task } from "../../shared/types.js";
import type { PullRequestHealth } from "../workspace/types.js";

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
    a.failing.join("|") === b.failing.join("|")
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
