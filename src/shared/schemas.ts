// zod schemas for everything that crosses a boundary: REST bodies from the UI
// and tool inputs from agents. Server code parses with these; the UI uses the
// inferred types so both sides agree.
import { z } from "zod";
import { MAX_WORKERS } from "./names.js";

const text = (max: number) => z.string().trim().min(1, "Can't be empty").max(max, `At most ${max} characters`);

// ---- REST (UI → server) ----

export const sendMessageBody = z.strictObject({
  /** An agent id. Defaults to the lead. */
  to: z.string().optional(),
  text: text(4000),
});
export type SendMessageBody = z.infer<typeof sendMessageBody>;

export const answerBody = z.strictObject({
  answer: text(4000),
});
export type AnswerBody = z.infer<typeof answerBody>;

export const markDoneBody = z.strictObject({
  taskId: z.string(),
});

// ---- MCP tool inputs (agent → server) ----
// Plain shapes (not z.object) because the MCP SDK takes a raw shape.

export const createTaskInput = {
  title: text(80).describe("Short and specific, like a PR title: 'Add a dark mode toggle'"),
  description: text(4000).describe(
    "What to build, where, and how to know it's done. The worker sees only this, so include everything they need.",
  ),
};

export const assignTaskInput = {
  taskId: z.string().describe("The task id from list_tasks"),
  workerName: z.string().describe("The worker's name, e.g. 'Ada'"),
};

export const updateTaskInput = {
  status: z.enum(["in_progress"]).describe("Use in_progress when you start. Opening a pull request moves it to review."),
  note: text(280).describe("One line on where you are: 'Tests pass, writing docs'"),
};

export const openPullRequestInput = {
  title: text(72).describe("Imperative mood: 'Add dark mode toggle'"),
  body: text(8000).describe("What changed, why, and how you tested it. No AI attribution lines."),
};

export const replyToReviewInput = {
  text: text(4000).describe("What you changed for the review, and anything you disagreed with and why. Posted on the PR."),
};

export const sendMessageInput = {
  to: z.string().describe("An agent's name (e.g. 'Dr. Deadline', 'Ada'), or 'human' for the person running Cubicle"),
  text: text(2000),
};

export const askHumanInput = {
  question: text(1000).describe(
    "One clear question. Include the options if there are any. Use this for decisions, keys and approvals.",
  ),
};

// ---- Config (.cubicle/config.json) ----

export const configSchema = z.strictObject({
  workers: z.number().int().min(1).max(MAX_WORKERS).default(2),
  model: z.string().optional(),
  /** Max spend for a single turn, in USD. */
  turnBudgetUsd: z.number().positive().max(50).default(1),
  /** Max total spend per agent, in USD. At the cap the agent stops and asks you. */
  agentBudgetUsd: z.number().positive().max(500).default(5),
  /** Extra Claude Code tool rules for workers, e.g. "Bash(make test:*)". */
  workerAllowedTools: z.array(z.string()).default([]),
  /** The branch new work starts from. Defaults to the repo's current branch. */
  baseBranch: z.string().optional(),
});
export type CubicleConfig = z.infer<typeof configSchema>;
