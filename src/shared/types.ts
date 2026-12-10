// The shapes the server and the web UI share. The server owns the state; the
// UI receives a full snapshot on connect and then one event per change.

import type { AuditGate, CheckerRole } from "./checkers.js";
import type { AgentSkill } from "./agent-skills.js";
import type { Skill } from "./skills.js";

/** lead plans; workers build; checkers (QA, the auditors, the reviewer) check what's built: see shared/checkers.ts. */
export type Role = "lead" | "worker" | CheckerRole;

/** What an agent is doing right now. Drives the desk light in the office. */
export type AgentStatus =
  | "off" // team not started
  | "idle" // waiting for work
  | "thinking" // model is generating
  | "working" // running a tool (editing, testing, ...)
  | "waiting" // asked the human something, waiting for the answer
  | "error"; // last turn failed

export interface Agent {
  id: string;
  name: string;
  role: Role;
  /** What this worker is best at (null for the lead). */
  skill: Skill | null;
  /** Claude model for this agent, when it differs from the team's. */
  model: string | null;
  /** Paused by the human: keeps its mail, takes no turns until resumed. */
  paused: boolean;
  status: AgentStatus;
  /** One short line for the speech bubble: "Editing src/app.ts". */
  activity: string | null;
  /** This session's context window use. Absent: not reported yet. */
  context?: ContextUsage;
  /** The task this agent is on (workers only). */
  taskId: string | null;
  /** Git branch of the agent's worktree (workers only). */
  branch: string | null;
  /** Claude Code session, resumed on every turn so the agent remembers. */
  sessionId: string | null;
  /**
   * The task the current session was started on (builders and checkers).
   * A different task starts a fresh session, so earlier tasks' history isn't
   * re-read, and paid for, on every step of the next one.
   */
  sessionTaskId?: string | null;
  /**
   * The lead's current turn was started only by Ask messages, so the planning
   * tools refuse. Saved, so it still holds for a turn kept running over a restart.
   */
  askOnly?: boolean;
  /** The last running cost total Claude Code reported for this agent's session, to count only what each turn adds. */
  sessionCost?: { sessionId: string; usd: number };
  /** Total model spend for this agent, in US dollars. */
  costUsd: number;
  /**
   * Some of this agent's spend isn't in costUsd: its runtime (Codex) reports
   * tokens but no price. The UI shows the cost as unknown, never as $0.
   */
  costUnknown?: true;
  /** Cubicle stopped this agent at its budget. Stays true after its card is closed, until it can take turns again. */
  outOfBudget?: boolean;
  /** Tokens used so far, for runtimes that report them (Codex). */
  tokens?: TokenUsage;
  /** The last running token total the runtime reported for this agent's session, to count only what each turn adds. */
  sessionTokens?: { sessionId: string; tokens: TokenUsage };
  turns: number;
  /** Waiting out a rate limit until this time (epoch ms). */
  rateLimitedUntil?: number | null;
}

/** How full the agent's context window was at its latest request. A null is something the runtime didn't report. */
export interface ContextUsage {
  used: number | null;
  model: string | null;
  window: number | null;
}

/** Tokens a model used. Cached input is part of input, and reasoning output part of output, as Codex reports them. */
export interface TokenUsage {
  input: number;
  cachedInput: number;
  output: number;
  reasoningOutput: number;
}

/**
 * backlog: waiting on other tasks · spec_ready: specced, can be assigned ·
 * checks: built, going through QA / security / review · review: ready for you.
 */
export type TaskStatus = "backlog" | "spec_ready" | "assigned" | "in_progress" | "checks" | "review" | "done";

/** Why a task is high risk. */
export type RiskReason = "auth" | "payments" | "data" | "infra" | "security" | "public_api";

/** What the lead writes before anyone builds: checked by Cubicle when the task is created. */
export interface TaskSpec {
  goal: string;
  /** What "done" means, one testable line each. The builder answers each by number. */
  acceptance: string[];
  edgeCases: string[];
  risk: "low" | "high";
  riskReasons: RiskReason[];
  /** Files to start with (they exist in the repo). */
  files: string[];
  /** Lines quoted from AGENTS.md / CLAUDE.md that apply (they really are in there). */
  rules: string[];
  /** Skills the lead picked for this task; each agent is told to load the ones it has. Older tasks have none. */
  skills?: AgentSkill[];
  /** Set when Cubicle raised the risk itself, and why. */
  raisedBecause?: string;
}

/** What the builder hands over with the pull request. */
export interface BuildReport {
  summary: string;
  tested: { commands: string[]; skipReason?: string };
  criteria: { criterion: number; met: boolean; evidence: string }[];
}

/** What QA handed back, and what Cubicle verified itself. */
export interface QaResult {
  passed: boolean;
  /** The test command Cubicle ran in QA's copy of the branch, or null if none is known. */
  command: string | null;
  exitCode: number | null;
  /** The last lines of the run's output. */
  output: string;
  /** False when Cubicle couldn't run the tests itself, so QA's word is all there is. */
  verified: boolean;
  testsAdded: string[];
  notes: string;
  failures: { test: string; reason: string }[];
  at: number;
}

/** How much a review finding matters. Critical and required block the task; optional and nit don't. */
export type ReviewSeverity = "critical" | "required" | "optional" | "nit";
/** What a finding is about: the reviewer's five areas, plus accessibility for the accessibility auditor. */
export type ReviewAxis = "correctness" | "readability" | "architecture" | "security" | "performance" | "accessibility";

export interface ReviewFinding {
  severity: ReviewSeverity;
  axis: ReviewAxis;
  /** Repo-relative path, and the line if there is one. */
  file: string;
  line?: number;
  issue: string;
  /** What to do about it. Required for critical and required findings. */
  fix?: string;
  /**
   * The problem was there before this change, or is outside what the task
   * asked for. It doesn't go back to the builder: you decide what happens.
   */
  outsideTask?: boolean;
}

/** What a reviewer or auditor handed back, after Cubicle checked it. */
export interface CodeReview {
  approved: boolean;
  summary: string;
  findings: ReviewFinding[];
  /** At least one thing done well, so the builder knows what to keep. */
  doneWell: string[];
  /** The commit that was reviewed: a later push needs a new review. */
  commit: string;
  /** How many times this check has asked for changes to the task, this time included. */
  changesAsked: number;
  /** You sent it back from a question about it (with what you said, if you typed it): the builder fixes all of it. */
  human?: { note?: string };
  at: number;
}

/** A check a built task goes through. */
export type CheckGate = "qa" | "security" | "accessibility" | "performance" | "review";
export interface CheckStep {
  gate: CheckGate;
  /** skipped: nobody hired for it. */
  status: "skipped" | "pending" | "running" | "passed" | "failed";
  note?: string;
}

/** A comment you left on a line of a task's diff. Kept in Cubicle only. */
export interface TaskComment {
  id: string;
  path: string;
  line: number;
  body: string;
  at: number;
}

/** A task branch's change against the base branch, as a patch. */
export interface TaskDiff {
  patch: string;
  /** True when the patch was too long and its end was left out. */
  cut: boolean;
}

export interface Task {
  id: string;
  /** Short and human: "Add a dark mode toggle". */
  title: string;
  /** What to build and how to know it's done. */
  description: string;
  status: TaskStatus;
  assigneeId: string | null;
  branch: string | null;
  prUrl: string | null;
  /** Last note from the worker: "Tests pass, opening PR". */
  note: string | null;
  /** Review feedback already handled (ids), so each comment goes back to the worker once. */
  reviewSeen?: string[];
  /**
   * What sent this task back to its builder ("Failing CI", "Merge conflicts",
   * "Review feedback"). Set while it is in progress on a send-back and cleared
   * when it leaves: the note can't say it, because the builder rewrites the note.
   */
  sentBack?: string;
  /** When a send-back began waiting for a busy builder (set once), so the longest-waiting is handed over first. */
  waitingSince?: number;
  /** Your comments on the diff that haven't reached the builder yet. */
  pendingComments?: TaskComment[];
  /** Tasks that must be done (merged) before this one can be assigned. */
  dependsOn?: string[];
  /** The open PR's health, from GitHub: review, checks, conflicts. */
  pr?: PrStatus;
  /** The lead's spec (every task created since specs began has one). */
  spec?: TaskSpec;
  /** In a plan the human hasn't started yet: it can't be assigned until they do. */
  awaitingApproval?: boolean;
  /**
   * A ticket: one branch the human named. The team builds it in parts, at the
   * same time; Cubicle folds each finished part into this task's branch, then
   * checks the whole branch and opens one pull request for it.
   */
  ticket?: boolean;
  /** The ticket this task is a part of (its id). A part is built on a private branch and never pushed on its own. */
  partOf?: string;
  /** A part: the order it was folded into its ticket (1 for the first). */
  foldedNo?: number;
  /** The builder's handoff: how each acceptance criterion was met, and how it was tested. */
  build?: BuildReport;
  /** The checks after building, in order. */
  checks?: CheckStep[];
  /** QA's last run on this task: what Cubicle itself ran, and what QA found. */
  qa?: QaResult;
  /**
   * Test files QA wrote or changed, with their git object id at handoff.
   * Builders can't change or delete them (Cubicle compares on every push).
   */
  qaOwned?: Record<string, string>;
  /** The branch's last commit when QA handed back, to show builders what they changed. */
  qaHead?: string;
  /** The branch's last commit when QA picked it up: QA's changes are everything after it. */
  qaStart?: string;
  /** Set while Cubicle runs the tests for QA's report in the background. A restart loses the run, so it's how Cubicle knows to ask QA again. */
  qaRun?: { command: string; startedAt: number };
  /** Each auditor's and the reviewer's last verdict on this task. */
  reviews?: Partial<Record<AuditGate, CodeReview>>;
  /** The branch's last commit when the current reviewer or auditor picked it up: their verdict covers exactly this. */
  reviewStart?: string;
  /** What it cost so far: every turn of a builder or checker that held it, from Claude Code's reports. */
  costUsd?: number;
  turns?: number;
  /** The same cost, split by who spent it: the builder ("worker") and each checker. */
  costByRole?: Partial<Record<Role, number>>;
  /**
   * Some turns on this task ran on a runtime that reports no price (Codex),
   * so costUsd counts only the priced ones and the real cost is higher.
   */
  costUnknown?: true;
  /**
   * What Cubicle checked, in Markdown: the plan, each check and the cost.
   * Posted as one comment on the PR (and kept up to date); kept here too, for a branch with no PR.
   */
  evidence?: string;
  createdAt: number;
  updatedAt: number;
  /** When work on it first started (in progress), and when it was done. */
  startedAt?: number;
  doneAt?: number;
  /** The GitHub issue this task resolves: its pull request closes it. */
  issue?: number;
}

/** An open GitHub issue you can hand to the team. */
export interface Issue {
  number: number;
  title: string;
  body: string;
  labels: string[];
  url: string;
}

/** How an open pull request is doing. */
export interface PrStatus {
  review: "none" | "pending" | "approved" | "changes_requested";
  checks: "none" | "pending" | "passing" | "failing";
  /** Names of the failing checks. */
  failing: string[];
  /** Checks that failed for a reason no code change can fix (a service's limit). They count as not run. */
  outside?: { name: string; reason: string }[];
  conflicts: boolean;
  /** Nothing is blocking it: no conflicts, checks green, approved or no review needed. You can merge. */
  ready: boolean;
}

/** Who a message is from or to: an agent id, or the human. */
export type Party = string | "human";

export interface Message {
  id: string;
  from: Party;
  to: Party;
  text: string;
  at: number;
  /**
   * For messages to an agent: "live" went straight into the turn it's in the
   * middle of, "waiting" sits in its inbox for its next turn, "seen" means it
   * has picked it up.
   */
  delivery?: "live" | "waiting" | "seen";
}

/** Something an agent needs from the human before it can go on. */
/** One answer an agent offers with its question: the human can pick it with one click. */
export interface Choice {
  label: string;
  /** What picking it means, in a line. */
  description?: string;
  /** The agent's pick, when it has one. */
  recommended?: boolean;
}

/** The plan card's answers, like Claude Code's when a plan is ready. */
export const PLAN_START = "Start";
export const PLAN_KEEP = "Keep planning";

export interface ActionItem {
  id: string;
  agentId: string;
  question: string;
  /** Answers to pick from (the human can still type their own). */
  options?: Choice[];
  /** A plan to approve: these tasks wait until the human picks Start. */
  plan?: { taskIds: string[] };
  /**
   * A website an agent's sandbox blocked: Allow adds it to the sandbox's list.
   * `alsoAsked` are other agents who needed the same site while this was open:
   * they hear the answer too.
   */
  website?: { domain: string; alsoAsked?: string[] };
  /**
   * A check and a builder that can't agree (asked for changes too many times,
   * or only about things outside the task): you decide what happens to it.
   */
  escalation?: { taskId: string; gate: Exclude<CheckGate, "qa"> };
  /**
   * QA passed the task, but Cubicle's sandboxed run of the tests failed with
   * `listen EPERM` (no local ports on macOS, ADR 026): code can't fix that, so
   * you pass QA's check and run the tests yourself, or send it back.
   */
  blockedPorts?: { taskId: string };
  answer: string | null;
  /** The human closed it without answering. */
  dismissed?: boolean;
  at: number;
}

/** One line in an agent's activity log. */
export interface LogEntry {
  id: string;
  agentId: string;
  kind: "text" | "tool" | "result" | "error" | "system";
  text: string;
  at: number;
}

export interface TeamState {
  repoName: string;
  /** A name for the office, from Settings. */
  officeName?: string | null;
  /** What the project is built with, detected from its manifest files. */
  stack?: ProjectStack | null;
  /** Agents that kept working while Cubicle was closed, picked back up at this start. */
  resumed?: { names: string[]; at: number } | null;
  /** GitHub issues the human handed to the lead that no task has linked yet. */
  handedIssues?: number[];
  running: boolean;
  demo: boolean;
  agents: Agent[];
  tasks: Task[];
  messages: Message[];
  actionItems: ActionItem[];
  log: LogEntry[];
}

/** Languages, frameworks and commands of the repo the team works on. */
export interface ProjectStack {
  languages: string[];
  frameworks: string[];
  packageManager: string | null;
  test: string | null;
  build: string | null;
  lint: string | null;
  typecheck: string | null;
}

/** One line of the setup checklist (the same checks as `cubicle doctor`). */
export interface SetupCheck {
  name: string;
  ok: boolean;
  /** A version, a path, or what's wrong. */
  detail: string;
  /** How to fix it, when not ok. */
  fix?: string;
  /** A command that fixes it, to copy. */
  command?: string;
  /** Required checks block real agents; optional ones only warn. */
  required: boolean;
}

/** Server → UI live updates (Server-Sent Events). */
export type ServerEvent =
  | { type: "snapshot"; state: TeamState }
  | { type: "agent"; agent: Agent }
  | { type: "task"; task: Task }
  /** The lead dropped a task nobody had started. */
  | { type: "task_removed"; taskId: string }
  | { type: "message"; message: Message }
  | { type: "action"; item: ActionItem }
  | { type: "log"; entry: LogEntry }
  | { type: "team"; running: boolean };

/** A recorded event and when it happened: one line of .cubicle/events.jsonl, and what replay plays. */
export type HistoryEvent = ServerEvent & { at: number };

export const TASK_COLUMNS: { status: TaskStatus; label: string; short: string; hint: string }[] = [
  { status: "backlog", label: "Backlog", short: "WAITING", hint: "Waiting on another task to be merged" },
  { status: "spec_ready", label: "Spec ready", short: "SPEC", hint: "Specced and checked, ready for a builder" },
  { status: "assigned", label: "Assigned", short: "ASSIGNED", hint: "A builder has it" },
  { status: "in_progress", label: "In progress", short: "DOING", hint: "Being built" },
  { status: "checks", label: "Checks", short: "CHECKS", hint: "Built, going through QA, security and review" },
  { status: "review", label: "Ready for you", short: "READY", hint: "Pull request open: yours to review and merge" },
  { status: "done", label: "Done", short: "DONE", hint: "Merged" },
];
