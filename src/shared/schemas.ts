// zod schemas for everything that crosses a boundary: REST bodies from the UI
// and tool inputs from agents. Server code parses with these; the UI uses the
// inferred types so both sides agree.
import { z } from "zod";
import { MAX_WORKERS, QA_NAME, REVIEWER_NAME, WORKER_NAMES } from "./names.js";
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

const RISK_REASON_KEYS = ["auth", "payments", "data", "infra", "security", "public_api"] as const;

/** The spec the lead writes with every task. Cubicle checks it before the task can be assigned. */
const specShape = {
  goal: text(300).describe("One sentence: what this achieves, and for whom"),
  acceptance: z
    .array(text(200))
    .min(1, "Give at least one acceptance criterion")
    .max(10)
    .describe("What 'done' means, one testable line each, like 'The toggle remembers the choice after a reload'. The builder answers each by number."),
  edgeCases: z.array(text(200)).max(10).optional().describe("Inputs and situations to handle (empty states, errors, limits)"),
  risk: z
    .enum(["low", "high"])
    .describe("high if it touches sign-in or access, payments, data or schema, infrastructure, security, or a public API; otherwise low"),
  riskReasons: z.array(z.enum(RISK_REASON_KEYS)).max(6).optional().describe("Required when risk is high: which of these it touches"),
  files: z.array(z.string().trim().min(1).max(200)).max(20).optional().describe("Repo-relative files the builder should start with (they must exist)"),
  rules: z
    .array(text(300))
    .max(10)
    .optional()
    .describe("Lines quoted word for word from AGENTS.md or CLAUDE.md that apply to this task (Cubicle checks they're really there)"),
};

export const createTaskInput = {
  title: text(80).describe("Short and specific, like a PR title: 'Add a dark mode toggle'"),
  description: text(4000).describe("Context for the builder: what to change, where, and anything they need to know."),
  ...specShape,
  dependsOn: taskIds,
};

export const editTaskInput = {
  taskId: z.string().describe("The task to change (not started yet)"),
  title: text(80).optional().describe("A new title"),
  description: text(4000).optional().describe("A new description"),
  ...Object.fromEntries(Object.entries(specShape).map(([k, v]) => [k, v.optional()])),
  dependsOn: taskIds,
} as const;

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
  body: text(8000).describe("What changed and why. No AI attribution lines. (Cubicle adds the acceptance checklist and how it was tested.)"),
  tested: z
    .strictObject({
      commands: z.array(text(200)).max(10).describe("The commands you ran to test it, like 'npm test'"),
      skipReason: text(300).optional().describe("Only if no test applies: why"),
    })
    .optional()
    .describe("How you tested it. Required for tasks with a spec."),
  criteria: z
    .array(
      z.strictObject({
        criterion: z.number().int().min(1).describe("The acceptance criterion's number, from get_my_task"),
        met: z.boolean(),
        evidence: text(300).describe("The test, file or check that shows it, like 'theme.test.ts: remembers dark after reload'"),
      }),
    )
    .max(10)
    .optional()
    .describe("One entry per acceptance criterion, by number. Required for tasks with a spec."),
};

export const reportTestsInput = {
  result: z.enum(["pass", "fail"]).describe("pass if the code meets the spec and every test passes; fail if you found a problem"),
  testsAdded: z.array(z.string().trim().min(1).max(200)).max(30).optional().describe("The test files you added or changed"),
  notes: text(1000).describe("What you tested, in a sentence or two"),
  failures: z
    .array(z.strictObject({ test: text(200).describe("The failing test, or the case"), reason: text(500).describe("What's wrong, specifically") }))
    .max(20)
    .optional()
    .describe("Required for a fail: each problem the builder must fix"),
};

export const submitReviewInput = {
  taskId: z.string().trim().min(1).max(40).describe("The task you reviewed, from get_my_task"),
  verdict: z.enum(["approve", "request_changes"]).describe("approve if nothing critical or required is left; request_changes otherwise"),
  summary: text(600).describe("One or two sentences: what the change does and your overall judgement"),
  findings: z
    .array(
      z.strictObject({
        severity: z
          .enum(["critical", "required", "optional", "nit"])
          .describe("critical: breaks things, loses data or opens a hole. required: must change before merge. optional: worth considering. nit: style, the author may ignore it"),
        axis: z.enum(["correctness", "readability", "architecture", "security", "performance"]),
        file: z.string().trim().min(1).max(200).describe("Repo-relative path"),
        line: z.number().int().min(1).optional(),
        issue: text(500).describe("What's wrong, specifically"),
        fix: z.string().trim().max(500).optional().describe("What to do instead. Required for critical and required findings"),
      }),
    )
    .max(25)
    .default([]),
  doneWell: z.array(text(300)).min(1, "Name at least one thing done well.").max(5).describe("What's good about the change and should stay"),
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

/** The QA tester, when hired. */
const qaSchema = z.strictObject({
  enabled: z.boolean().default(false),
  name: z
    .string()
    .regex(/^[A-Za-z][A-Za-z'-]{0,15}$/, "A name is one word of letters, up to 16 characters.")
    .default(QA_NAME),
  model: z.string().trim().min(1).max(60).optional(),
});

/** The code reviewer, when hired. */
const reviewerSchema = z.strictObject({
  enabled: z.boolean().default(false),
  name: z
    .string()
    .regex(/^[A-Za-z][A-Za-z'-]{0,15}$/, "A name is one word of letters, up to 16 characters.")
    .default(REVIEWER_NAME),
  model: z.string().trim().min(1).max(60).optional(),
});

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
    /** A QA tester: writes tests against each task's spec and runs the suite before the task reaches you. */
    qa: qaSchema.optional(),
    /** A code reviewer: reads every build's diff against its spec and approves it or sends it back before it reaches you. */
    reviewer: reviewerSchema.optional(),
    /** The command QA's runs are checked with (Cubicle runs it itself). Defaults to the detected test command. */
    testCommand: z.string().trim().min(1).max(300).optional(),
  })
  .superRefine((config, ctx) => {
    const names = (config.team ?? Array.from({ length: config.workers }, () => ({}) as TeamMember)).map((m, i) =>
      (m.name ?? WORKER_NAMES[i] ?? "").toLowerCase(),
    );
    const qaName = config.qa?.enabled ? (config.qa.name ?? QA_NAME).toLowerCase() : null;
    if (qaName && (names.includes(qaName) || qaName === "lead"))
      ctx.addIssue({ code: "custom", path: ["qa", "name"], message: `A builder is already called "${qaName}". Give the QA tester another name.` });
    const reviewerName = config.reviewer?.enabled ? (config.reviewer.name ?? REVIEWER_NAME).toLowerCase() : null;
    if (reviewerName && (names.includes(reviewerName) || reviewerName === "lead" || reviewerName === qaName))
      ctx.addIssue({
        code: "custom",
        path: ["reviewer", "name"],
        message: `Someone on the team is already called "${reviewerName}". Give the reviewer another name.`,
      });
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
  qa: qaSchema.default({ enabled: false, name: QA_NAME }),
  reviewer: reviewerSchema.default({ enabled: false, name: REVIEWER_NAME }),
  testCommand: z.string().trim().max(300).optional(),
});
export type Settings = z.infer<typeof settingsBody>;

/** Shown instead of a secret value; saving it back keeps the old value. */
export const SECRET_MASK = "••••••••";
