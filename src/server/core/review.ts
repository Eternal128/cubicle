// The review-comment loop's rules: which feedback an agent should act on,
// how it's worded for the agent, and the marker that keeps an agent's own
// replies from coming back to it. Pure, so it's unit-tested.
import type { Task, TaskComment } from "../../shared/types.js";
import type { ReviewItem } from "../workspace/types.js";

/** The send-back kind for the human's comments on the diff in Cubicle. */
export const YOUR_COMMENTS = "Your comments";
/** The send-back kind for review comments on the pull request. */
export const REVIEW_FEEDBACK = "Review feedback";
/** Send-backs a person asked for: the builder steps up its effort for them as for a checker's. */
export const PEOPLE_SEND_BACKS: readonly string[] = [YOUR_COMMENTS, REVIEW_FEEDBACK];

/** Hidden in every comment an agent posts, so Cubicle never sends its own replies back. */
export const CUBICLE_MARKER = "<!-- cubicle:agent-reply -->";

const MAX_BODY = 1500;

/** Feedback an agent should act on. */
export function isActionable(item: ReviewItem): boolean {
  if (item.body.includes(CUBICLE_MARKER)) return false;
  const body = item.body.trim();
  switch (item.kind) {
    case "inline":
      return body.length > 0; // a comment on a line of code, from a person or a bot
    case "review":
      // Bots' review summaries repeat their line comments; a person's review counts if it says something.
      if (item.bot) return false;
      return item.state === "CHANGES_REQUESTED" || (body.length > 0 && item.state !== "APPROVED");
    case "comment":
      return !item.bot && body.length > 0; // a person's general comment (bots post summaries here)
  }
}

function clip(text: string): string {
  const t = text.trim();
  return t.length > MAX_BODY ? `${t.slice(0, MAX_BODY - 1)}…` : t;
}

/** Your comment on a line of the diff, as the loop reads GitHub's line comments. */
export function commentItem(c: TaskComment): ReviewItem {
  return { id: c.id, author: "human", bot: false, kind: "inline", body: c.body, path: c.path, line: c.line };
}

/**
 * When waiting comments can reach the builder: "send_back" a task that's in
 * review, "tell" a builder who already holds it, or "wait" (the checks have
 * the branch, or the builder hasn't picked it up).
 */
export function commentRoute(task: Pick<Task, "id" | "status">, builder: { taskId: string | null }): "send_back" | "tell" | "wait" {
  if (task.status === "review") return "send_back";
  const holds = builder.taskId === task.id && (task.status === "assigned" || task.status === "in_progress");
  return holds ? "tell" : "wait";
}

/** What the worker receives when feedback comes back. */
export function feedbackNotice(task: Pick<Task, "id" | "title" | "branch" | "prUrl">, items: ReviewItem[]): string {
  const pr = /\/pull\/(\d+)/.exec(task.prUrl ?? "")?.[1];
  const lines = items.map((item) => {
    const where = item.path ? ` on ${item.path}${item.line ? `:${item.line}` : ""}` : "";
    const verdict = item.state === "CHANGES_REQUESTED" ? " (changes requested)" : "";
    return `- ${item.author}${where}${verdict}:\n${clip(item.body)
      .split("\n")
      .map((l) => `  ${l}`)
      .join("\n")}`;
  });
  return [
    `Review feedback on ${pr ? `PR #${pr}` : "your pull request"} for ${task.id} "${task.title}":`,
    "",
    ...lines,
    "",
    `Your branch ${task.branch} is checked out in your worktree and up to date.`,
    "1. Make the changes the feedback asks for. If you think a comment is wrong, don't change the code for it: explain why instead.",
    "2. Run the tests, then commit (no AI attribution lines).",
    pr
      ? "3. reply_to_review with a short note: what you changed, and anything you disagreed with and why."
      : "3. There's no pull request to reply on: say what you changed, and anything you disagreed with and why, in open_pull_request's body.",
    "4. open_pull_request again: it pushes your commits to the same PR and puts the task back in review.",
  ].join("\n");
}

/** Feedback not handled yet, and worth acting on. */
export function newFeedback(task: Pick<Task, "reviewSeen">, items: ReviewItem[]): { fresh: ReviewItem[]; seen: string[] } {
  const seen = new Set(task.reviewSeen ?? []);
  const unseen = items.filter((i) => !seen.has(i.id));
  return { fresh: unseen.filter(isActionable), seen: [...seen, ...unseen.map((i) => i.id)] };
}
