// zod schemas for everything that crosses a boundary: REST bodies from the UI
// and tool inputs from agents. Server code parses with these; the UI uses the
// inferred types so both sides agree.
import { z } from "zod";
import { MAX_WORKERS, WORKER_NAMES } from "./names.js";
import { SKILL_KEYS, type Skill } from "./skills.js";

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

export const consoleBody = z.strictObject({
  command: text(2000),
});

export const markDoneBody = z.strictObject({
  taskId: z.string(),
});

// ---- MCP tool inputs (agent → server) ----
// Plain shapes (not z.object) because the MCP SDK takes a raw shape.

const taskIds = z
  .array(z.string().max(40))
  .max(10)
  .optional()
  .describe("Ids of tasks that must be merged before this one can start (from create_task or list_tasks). Leave out if it can start now.");

export const createTaskInput = {
  title: text(80).describe("Short and specific, like a PR title: 'Add a dark mode toggle'"),
  description: text(4000).describe(
    "What to build, where, and how to know it's done. The worker sees only this, so include everything they need.",
  ),
  dependsOn: taskIds,
};

export const editTaskInput = {
  taskId: z.string().describe("The backlog task to change"),
  title: text(80).optional().describe("A new title"),
  description: text(4000).optional().describe("A new description"),
  dependsOn: taskIds,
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
  question: text(1000).describe("One clear question. Include the options if there are any. Use this for decisions, keys and approvals."),
};

// ---- Config (.cubicle/config.json) ----

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Variables an agent can't be given: they'd break how Claude Code or Cubicle runs. */
export const RESERVED_ENV = ["PATH", "HOME", "NODE_OPTIONS", "CLAUDE_CODE_ENTRYPOINT"];
const envVars = z
  .record(z.string().regex(ENV_NAME, "A variable name is letters, digits and _, not starting with a digit."), z.string().max(4000))
  .refine((env) => !Object.keys(env).some((k) => RESERVED_ENV.includes(k)), `These can't be set: ${RESERVED_ENV.join(", ")}.`);

const forRoles = z.array(z.enum(["lead", "worker"])).min(1).default(["worker"]);

/** An extra MCP server for agents: a local command, or a remote URL. */
export const mcpServerSchema = z.union([
  z.strictObject({ command: z.string().trim().min(1), args: z.array(z.string()).default([]), env: envVars.default({}), for: forRoles }),
  z.strictObject({ url: z.url({ protocol: /^https?$/ }), headers: z.record(z.string(), z.string().max(4000)).default({}), for: forRoles }),
]);
export type McpServer = z.infer<typeof mcpServerSchema>;

const mcpServers = z
  .record(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,30}$/, "A server name is lowercase letters, digits, - and _."), mcpServerSchema)
  .refine((servers) => !("cubicle" in servers), `"cubicle" is Cubicle's own server. Pick another name.`);

/** One worker in `team`: any field left out keeps the default for that seat. */
export const teamMemberSchema = z.strictObject({
  name: z
    .string()
    .regex(/^[A-Za-z][A-Za-z'-]{0,15}$/, "A name is one word of letters, up to 16 characters.")
    .optional(),
  skill: z.enum(SKILL_KEYS as [Skill, ...Skill[]]).optional(),
  model: z.string().min(1).optional(),
});
export type TeamMember = z.infer<typeof teamMemberSchema>;

export const configSchema = z
  .strictObject({
    workers: z.number().int().min(1).max(MAX_WORKERS).default(2),
    /** Name, specialty and model per worker seat. Its length sets the team size when given. */
    team: z.array(teamMemberSchema).min(1).max(MAX_WORKERS).optional(),
    model: z.string().optional(),
    /** Max spend for a single turn, in USD. */
    turnBudgetUsd: z.number().positive().max(50).default(1),
    /** Max total spend per agent, in USD. At the cap the agent stops and asks you. */
    agentBudgetUsd: z.number().positive().max(500).default(5),
    /** Extra Claude Code tool rules for workers, e.g. "Bash(make test:*)". */
    workerAllowedTools: z.array(z.string()).default([]),
    /** The branch new work starts from. Defaults to the repo's current branch. */
    baseBranch: z.string().optional(),
    /** A name for the office, shown on the sign and in the tab. */
    officeName: z.string().trim().max(40).optional(),
    /** Extra MCP servers agents can use, by name. */
    mcpServers: mcpServers.default({}),
    /** Environment variables for every agent's Claude Code process (API keys for tests, say). */
    env: envVars.default({}),
    /** When Cubicle closes, agents in the middle of a turn finish it; Cubicle picks them up when it starts again. */
    keepAgentsRunning: z.boolean().default(true),
  })
  .superRefine((config, ctx) => {
    const names = (config.team ?? []).map((m, i) => (m.name ?? WORKER_NAMES[i] ?? "").toLowerCase());
    const dupe = names.find((n, i) => names.indexOf(n) !== i);
    if (dupe)
      ctx.addIssue({
        code: "custom",
        path: ["team"],
        message: `Two workers are called "${dupe}". Give each a different name.`,
      });
    if (names.includes("lead"))
      ctx.addIssue({
        code: "custom",
        path: ["team"],
        message: `"Lead" is taken by the lead. Pick another name.`,
      });
  });
export type CubicleConfig = z.infer<typeof configSchema>;

// ---- Settings (UI → server) ----

/** Everything the Settings window edits. Saved to .cubicle/config.json and applied at once. */
export const settingsBody = z.strictObject({
  team: z
    .array(
      z.strictObject({
        name: teamMemberSchema.shape.name.unwrap(),
        skill: teamMemberSchema.shape.skill.unwrap(),
        model: z.string().trim().max(60).optional(),
      }),
    )
    .min(1, "Keep at least one worker.")
    .max(MAX_WORKERS, `At most ${MAX_WORKERS} workers fit in the office.`),
  model: z.string().trim().max(60).optional(),
  turnBudgetUsd: z.number().positive().max(50),
  agentBudgetUsd: z.number().positive().max(500),
  workerAllowedTools: z.array(z.string().trim().min(1).max(200)).max(50),
  officeName: z.string().trim().max(40).optional(),
  mcpServers: mcpServers.default({}),
  env: envVars.default({}),
  keepAgentsRunning: z.boolean().default(true),
});
export type Settings = z.infer<typeof settingsBody>;

/** Shown instead of a secret value; saving it back keeps the old value. */
export const SECRET_MASK = "••••••••";
