// zod schemas for everything that crosses a boundary: REST bodies from the UI
// and tool inputs from agents. Server code parses with these; the UI uses the
// inferred types so both sides agree.
import { AGENT_SKILL_NAMES, type AgentSkill } from "./agent-skills.js";
import { COST_PROFILES } from "./cost-profiles.js";
import { z } from "zod";
import { CHECKERS, type CheckerRole, noun } from "./checkers.js";
import { MAX_WORKERS, WORKER_NAMES } from "./names.js";
import { SKILL_KEYS, type Skill } from "./skills.js";

const text = (max: number) => z.string().trim().min(1, "Can't be empty").max(max, `At most ${max} characters`);

// ---- REST (UI → server) ----

/** "ask": just answer me. "build": go and get it built (what a message without a mode means). */
export const messageMode = z.enum(["ask", "build"]);
export type MessageMode = z.infer<typeof messageMode>;

export const sendMessageBody = z.strictObject({
  /** An agent id. Defaults to the lead. */
  to: z.string().optional(),
  text: text(4000),
  /** Makes the message one ticket, built in parts and shipped on this branch (Cubicle checks the name). */
  branch: z.string().trim().min(1).max(120).optional(),
  /** Left out: "build". A ticket (a message with a branch) is always built. */
  mode: messageMode.optional(),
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

// ---- Which office this is (server → `cubicle mcp`) ----

/** A new random id every run. The bridge checks it against .cubicle/server.json so it never drives another run's office. */
export const officeInstance = z.string().regex(/^[\w-]{8,64}$/, "Isn't a Cubicle office id");

export const officeIdentity = z.object({ instance: officeInstance });
export type OfficeIdentity = z.infer<typeof officeIdentity>;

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
  skills: z
    .array(z.enum(AGENT_SKILL_NAMES as [AgentSkill, ...AgentSkill[]]))
    .max(6)
    .optional()
    .describe("Skills the builder should load before changing anything: the ones whose moment is in this task, usually two to four, by name without the pack (\"interface-craft\")"),
};

export const createTaskInput = {
  title: text(80).describe("Short and specific, like a PR title: 'Add a dark mode toggle'"),
  description: text(4000).describe("Context for the builder: what to change, where, and anything they need to know."),
  ...specShape,
  dependsOn: taskIds,
  issue: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("The GitHub issue this task resolves, if the human handed you one: its pull request will close it"),
};

export const editTaskInput = {
  taskId: z.string().describe("The task to change (not started yet)"),
  title: text(80).optional().describe("A new title"),
  description: text(4000).optional().describe("A new description"),
  ...Object.fromEntries(Object.entries(specShape).map(([k, v]) => [k, v.optional()])),
  dependsOn: taskIds,
} as const;

export const dropTaskInput = {
  taskId: z.string().describe("The task to drop (nobody has started it)"),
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
        axis: z.enum(["correctness", "readability", "architecture", "security", "performance", "accessibility"]),
        file: z.string().trim().min(1).max(200).describe("Repo-relative path"),
        line: z.number().int().min(1).optional(),
        issue: text(500).describe("What's wrong, specifically"),
        fix: z.string().trim().max(500).optional().describe("What to do instead. Required for critical and required findings"),
        outsideTask: z
          .boolean()
          .optional()
          .describe("true if the problem was already there before this change, or is outside what the task asked for. It won't go back to the builder; the human decides"),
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
  question: text(1000).describe("One clear question. Use this for decisions, keys and approvals."),
  options: z
    .array(
      z.strictObject({
        label: text(60).describe("The answer, short: 'Business days only'"),
        description: z.string().trim().max(200).optional().describe("What picking it means, in a line"),
        recommended: z.boolean().optional().describe("true on your pick (at most one)"),
      }),
    )
    .min(2, "Give at least two options, or none.")
    .max(4, "At most four options; the human can always type their own answer.")
    .optional()
    .describe("When the answer is one of a few choices, list them (2-4), your recommendation first: the human answers with one click. Leave out for open questions."),
};

// ---- The sandbox: where agents' commands may go ----

/** Sites agents' commands can reach in the sandbox from the start: package registries, so installs and builds work. */
export const DEFAULT_ALLOWED_DOMAINS = [
  "registry.npmjs.org",
  "registry.yarnpkg.com",
  "pypi.org",
  "files.pythonhosted.org",
  "crates.io",
  "index.crates.io",
  "static.crates.io",
  "proxy.golang.org",
  "sum.golang.org",
];

/** A website an agent may reach: a domain, or *. and a domain for all its subdomains. Never everything at once. */
export const websiteDomain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    "A website is a domain like api.example.com, or *.example.com for all its subdomains.",
  );

export const sandboxSchema = z.strictObject({
  /** Agents' commands run in Claude Code's sandbox: writes only in their own folder, the network only to allowed sites. */
  enabled: z.boolean(),
  allowedDomains: z.array(websiteDomain).max(100, "At most 100 websites."),
});
export type SandboxSettings = z.infer<typeof sandboxSchema>;
export const DEFAULT_SANDBOX: SandboxSettings = { enabled: true, allowedDomains: DEFAULT_ALLOWED_DOMAINS };

/** Folders with credentials that sandboxed commands may not read: agents' commands, and Cubicle's run of QA's tests. */
export const SECRET_FOLDERS = ["~/.ssh", "~/.aws", "~/.gnupg", "~/.config/gh", "~/.config/gcloud", "~/.azure", "~/.kube", "~/.docker", "~/.netrc"];

export const requestWebsiteInput = {
  domain: websiteDomain.describe("The site a command needs and the sandbox blocked, e.g. api.stripe.com"),
  why: text(300).describe("Why the work needs it, in a sentence the human can judge"),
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

/** A checker (QA, an auditor, the reviewer), when hired. */
const checkerSchema = (name: string) =>
  z.strictObject({
    enabled: z.boolean().default(false),
    name: z
      .string()
      .regex(/^[A-Za-z][A-Za-z'-]{0,15}$/, "A name is one word of letters, up to 16 characters.")
      .default(name),
    model: z.string().trim().min(1).max(60).optional(),
  });
export type CheckerSetting = z.infer<ReturnType<typeof checkerSchema>>;
const checkerShape = <T>(each: (role: CheckerRole, name: string) => T) =>
  Object.fromEntries(CHECKERS.map((c) => [c.role, each(c.role, c.name)])) as Record<CheckerRole, T>;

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

/**
 * Which coding agent runs each turn. "agent-sdk" is Claude Code through the Agent SDK, paid from an
 * API key (docs/decisions/025-agent-sdk-runtime.md). Codex is experimental: docs/decisions/022-codex-runtime.md.
 */
export const RUNTIMES = ["claude", "agent-sdk", "codex"] as const;
export type RuntimeKind = (typeof RUNTIMES)[number];

export const configSchema = z
  .strictObject({
    /** "claude" (Claude Code, the default), "agent-sdk" (Claude Code through the Agent SDK, on an API key) or "codex" (OpenAI's Codex CLI, experimental). One choice for the whole team. */
    runtime: z.enum(RUNTIMES, { message: `runtime is "claude", "agent-sdk" or "codex".` }).default("claude"),
    workers: z.number().int().min(1).max(MAX_WORKERS).default(2),
    /** Name, specialty and model per worker seat. Its length sets the team size when given. */
    team: z.array(teamMemberSchema).min(1).max(MAX_WORKERS).optional(),
    model: z.string().optional(),
    /** The lead's own model, when it should differ from the team's (planning can often use a cheaper one). */
    leadModel: z.string().trim().min(1).max(60).optional(),
    /**
     * Which model and effort each role gets when no model is set for it: see
     * shared/cost-profiles.ts. "max" is every agent on the team model at
     * Claude Code's default effort.
     */
    costProfile: z.enum(COST_PROFILES).default("economy"),
    /** Max spend for a single turn, in USD. */
    turnBudgetUsd: z.number().positive().max(50).default(1),
    /** Max total spend per agent, in USD. At the cap the agent stops and asks you. */
    agentBudgetUsd: z.number().positive().max(500).default(5),
    /** The longest Cubicle waits for a rate limit to reset by itself, in hours. Further off, it asks you. */
    rateLimitMaxWaitHours: z.number().positive().max(168).default(6),
    /** Extra Claude Code tool rules for workers, e.g. "Bash(make test:*)". */
    workerAllowedTools: z.array(z.string()).default([]),
    /** The branch new work starts from. Defaults to the repo's current branch. */
    baseBranch: z.string().optional(),
    /** A name for the office, shown on the sign and in the tab. */
    officeName: z.string().trim().max(40).optional(),
    /** An agent with no tool call on its task for this long gets one nudge, then an action item for you. */
    nudgeAfterMinutes: z.number().positive().max(1440).default(10),
    /** Extra MCP servers agents can use, by name. */
    mcpServers: mcpServers.default({}),
    /** Environment variables for every agent's Claude Code process (API keys for tests, say). */
    env: envVars.default({}),
    /**
     * Variables from your shell that agents get even though they look secret
     * (agents don't get tokens, keys or passwords from your shell otherwise).
     */
    passEnv: z.array(z.string().regex(ENV_NAME, "A variable name is letters, digits and _, not starting with a digit.")).max(100).default([]),
    /** When Cubicle closes, agents in the middle of a turn finish it; Cubicle picks them up when it starts again. */
    keepAgentsRunning: z.boolean().default(true),
    /** The lead shows you each plan, and nothing is handed out until you click Start. */
    approvePlans: z.boolean().default(true),
    /**
     * Each agent loads its role's skills (agent-skills/, ADR 024). Off: agents
     * work from their briefs alone, as before skills. Not in the Settings
     * window; the skills benchmark turns it off to compare.
     */
    agentSkills: z.boolean().default(true),
    /** Agents' commands run sandboxed, reaching only these websites. */
    sandbox: sandboxSchema.default(DEFAULT_SANDBOX),
    /** The checkers you've hired (qa, security, accessibility, performance, reviewer): see shared/checkers.ts. */
    ...checkerShape((_, name) => checkerSchema(name).optional()),
    /** The command QA's runs are checked with (Cubicle runs it itself). Defaults to the detected test command. */
    testCommand: z.string().trim().min(1).max(300).optional(),
  })
  .superRefine((config, ctx) => {
    const names = (config.team ?? Array.from({ length: config.workers }, () => ({}) as TeamMember)).map((m, i) =>
      (m.name ?? WORKER_NAMES[i] ?? "").toLowerCase(),
    );
    // Everyone hired needs a name of their own: builders, the lead and each checker.
    const taken = new Set([...names, "lead"]);
    for (const c of CHECKERS) {
      const hired = config[c.role];
      if (!hired?.enabled) continue;
      const name = (hired.name ?? c.name).toLowerCase();
      if (taken.has(name))
        ctx.addIssue({ code: "custom", path: [c.role, "name"], message: `Someone on the team is already called "${name}". Give the ${noun(c)} another name.` });
      taken.add(name);
    }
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

// ---- comments on a task's diff (UI → server) ----

export const commentBody = z.strictObject({
  path: z.string().trim().min(1, "Say which file.").max(500).regex(/^[^\r\n]*$/, "A file path is one line."),
  line: z.number().int().positive(),
  body: z.string().trim().min(1, "Write a comment.").max(1500, "Keep a comment under 1500 characters."),
});
export type CommentInput = z.infer<typeof commentBody>;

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
  leadModel: z.string().trim().max(60).optional(),
  costProfile: z.enum(COST_PROFILES).default("economy"),
  turnBudgetUsd: z.number().positive().max(50),
  agentBudgetUsd: z.number().positive().max(500),
  workerAllowedTools: z.array(z.string().trim().min(1).max(200)).max(50),
  officeName: z.string().trim().max(40).optional(),
  mcpServers: mcpServers.default({}),
  // Not sent means "keep what is saved", so there is no default: a save that leaves env out must not clear it.
  env: envVars.optional(),
  /** Variables to remove by name. Only these are cleared; anything else left out of `env` is kept. Never returned by GET. */
  clearEnv: z.array(z.string().max(200)).max(500).optional(),
  keepAgentsRunning: z.boolean().default(true),
  approvePlans: z.boolean().default(true),
  sandbox: sandboxSchema.default(DEFAULT_SANDBOX),
  ...checkerShape((_, name) => checkerSchema(name).default({ enabled: false, name })),
  testCommand: z.string().trim().max(300).optional(),
});
export type Settings = z.infer<typeof settingsBody>;

export { SECRET_MASK } from "./mask.js";
