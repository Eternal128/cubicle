// The quality and cost report behind `cubicle report`: what the agents did,
// what the checks caught, what you decided, and what it cost. It reads the
// saved state (.cubicle/state.json) and the event log (.cubicle/events.jsonl)
// that the caller has already loaded. Pure: no files, no clock, no Node
// built-ins, so it is unit-tested and could run in the browser.
//
// Why both sources: state.json holds the latest of everything, and the event
// log holds the history (each verdict, when a PR opened or merged, how spend
// grew). Neither alone answers "since this date".
import type { ActionItem, Agent, CheckGate, ReviewFinding, ReviewSeverity, Role, ServerEvent, Task, TaskStatus, TeamState } from "../../shared/types.js";
import { CHECKER_ROLES, checker, GATE_ORDER, isChecker } from "../../shared/checkers.js";
import { type CsvCell, toCsv } from "./csv.js";
import { GATE_LABEL } from "./spec.js";
import { isGoAhead } from "./tool-host.js";

/** One line of .cubicle/events.jsonl: a ServerEvent and when it happened. */
export type HistoryEvent = ServerEvent & { at: number };

export interface ReportInput {
  state: Partial<TeamState>;
  events: readonly HistoryEvent[];
  /** Only count what happened at or after this time (ms since 1970), or everything. */
  since: number | null;
  /** The time the report is made: injected so tests don't depend on the clock. */
  now: number;
}

export const SEVERITIES: readonly ReviewSeverity[] = ["critical", "required", "optional", "nit"];

export interface CheckSummary {
  gate: CheckGate;
  label: string;
  /** Tasks this check gave a verdict on. */
  tasks: number;
  /** Tasks whose first verdict from this check was a pass. */
  passedFirstTime: number;
  /** Tasks this check sent back at least once. */
  sentBack: number;
  /** How many times it sent a task back, in all. */
  sendBacks: number;
  findings: Record<ReviewSeverity, number>;
}

export interface TaskRow {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  assignee: string | null;
  branch: string | null;
  prUrl: string | null;
  createdAt: number;
  updatedAt: number;
  prOpenedAt: number | null;
  mergedAt: number | null;
  /** What the task cost, when Cubicle recorded it. Null means not recorded, not zero. */
  costUsd: number | null;
}

/** One verdict from a check: QA's test run, or an auditor's or the reviewer's review. */
export interface CheckRow {
  taskId: string;
  taskTitle: string;
  gate: CheckGate;
  at: number;
  result: "passed" | "failed";
  summary: string;
  /** QA only: did Cubicle run the tests itself, with what, and how did it end? */
  testsRunByCubicle: boolean | null;
  testCommand: string | null;
  exitCode: number | null;
  failingTests: number | null;
}

export interface FindingRow {
  taskId: string;
  taskTitle: string;
  gate: CheckGate;
  at: number;
  severity: ReviewSeverity;
  area: ReviewFinding["axis"];
  file: string;
  line: number | null;
  issue: string;
  fix: string | null;
}

export type DecisionOutcome = "answered" | "dismissed" | "plan started" | "plan changed" | "closed by Cubicle" | "waiting";

export interface DecisionRow {
  id: string;
  askedBy: string;
  kind: "question" | "plan" | "website";
  question: string;
  answer: string | null;
  outcome: DecisionOutcome;
  askedAt: number;
  /** When you answered or dismissed it (from the event log), if known. */
  decidedAt: number | null;
}

export interface AgentCost {
  id: string;
  name: string;
  role: Role;
  usd: number;
}

export interface RoleCost {
  role: Role;
  label: string;
  usd: number;
}

export interface Report {
  repoName: string;
  generatedAt: number;
  since: number | null;
  /** False when there was no event log: history-based numbers then come from the latest state only. */
  hasHistory: boolean;
  tasks: { done: number; readyForYou: number; inChecks: number; open: number; total: number };
  pullRequests: { opened: number; merged: number };
  checks: CheckSummary[];
  qa: { runs: number; passed: number; failed: number; runByCubicle: number; failingTests: number };
  decisions: { answered: number; dismissed: number; plansStarted: number; plansChanged: number; waiting: number };
  cost: {
    /** Null when it can't be known (a --since date without an event log). */
    totalUsd: number | null;
    byRole: RoleCost[];
    byAgent: AgentCost[];
    /** All spend in the period divided by the PRs merged in it. */
    perMergedPrUsd: number | null;
    /** Whether any task carries its own cost. When false, per-task cost is "not recorded". */
    perTaskRecorded: boolean;
    /** The average recorded cost of the merged tasks, when tasks carry their own cost. */
    recordedPerMergedPrUsd: number | null;
    notes: string[];
  };
  rows: { tasks: TaskRow[]; checks: CheckRow[]; findings: FindingRow[]; decisions: DecisionRow[] };
}

const OPEN: readonly TaskStatus[] = ["backlog", "spec_ready", "assigned", "in_progress"];

export const PER_TASK_NOT_RECORDED =
  "Per-task cost: not recorded. These tasks ran before Cubicle saved what each task cost, or on Codex, which reports no price.";

/** Builds the report. Everything is counted from the inputs; nothing is estimated. */
export function buildReport(input: ReportInput): Report {
  const { state, events, since, now } = input;
  const inWindow = (at: number) => since === null || at >= since;
  const tasks = state.tasks ?? [];
  const names = agentNames(state, events);
  const titles = new Map(tasks.map((t) => [t.id, t.title]));
  const titleOf = (id: string) => titles.get(id) ?? id;

  // Every saved copy of every task, oldest first, then the latest from state.json.
  const snapshots: { at: number; task: Task }[] = [];
  for (const event of events) {
    if (event.type === "task") snapshots.push({ at: event.at, task: event.task });
    if (event.type === "snapshot") for (const task of event.state.tasks) snapshots.push({ at: event.at, task });
  }
  for (const task of tasks) snapshots.push({ at: task.updatedAt, task });
  const hasHistory = events.length > 0;

  // When each PR first appeared, and when each task was first done (merged).
  const prFirstSeen = new Map<string, number>();
  const mergedAt = new Map<string, number>();
  const prOpenedAt = new Map<string, number>();
  for (const { at, task } of snapshots) {
    if (task.prUrl && !prFirstSeen.has(task.prUrl)) prFirstSeen.set(task.prUrl, at);
    if (task.prUrl && !prOpenedAt.has(task.id)) prOpenedAt.set(task.id, at);
    if (task.status === "done" && !mergedAt.has(task.id)) mergedAt.set(task.id, at);
  }

  const scoped = tasks.filter((t) => inWindow(t.updatedAt));
  const taskRows: TaskRow[] = scoped.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    assignee: t.assigneeId ? (names.get(t.assigneeId)?.name ?? t.assigneeId) : null,
    branch: t.branch,
    prUrl: t.prUrl,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    prOpenedAt: prOpenedAt.get(t.id) ?? null,
    mergedAt: t.status === "done" ? (mergedAt.get(t.id) ?? t.updatedAt) : null,
    costUsd: recordedCost(t),
  }));
  const merged = tasks.filter((t) => t.status === "done" && t.prUrl && inWindow(mergedAt.get(t.id) ?? t.updatedAt));

  const { checkRows, findingRows } = verdicts(snapshots, titleOf, inWindow);
  const decisionRows = decisions(state.actionItems ?? [], events, names).filter((d) => inWindow(d.decidedAt ?? d.askedAt));
  const cost = costs(state, events, since, names);

  const qaRows = checkRows.filter((r) => r.gate === "qa");
  const perTaskRecorded = taskRows.some((t) => t.costUsd !== null);
  const recordedMerged = merged.map(recordedCost).filter((c): c is number => c !== null);
  const notes = [...cost.notes];
  if (!perTaskRecorded) notes.push(PER_TASK_NOT_RECORDED);
  if (!hasHistory) notes.push("No event log (.cubicle/events.jsonl) was found, so checks show only each task's latest verdicts.");

  return {
    repoName: state.repoName ?? "this repo",
    generatedAt: now,
    since,
    hasHistory,
    tasks: {
      done: scoped.filter((t) => t.status === "done").length,
      readyForYou: scoped.filter((t) => t.status === "review").length,
      inChecks: scoped.filter((t) => t.status === "checks").length,
      open: scoped.filter((t) => OPEN.includes(t.status)).length,
      total: scoped.length,
    },
    pullRequests: { opened: [...prFirstSeen.values()].filter(inWindow).length, merged: merged.length },
    checks: summarizeChecks(checkRows, findingRows, snapshots),
    qa: {
      runs: qaRows.length,
      passed: qaRows.filter((r) => r.result === "passed").length,
      failed: qaRows.filter((r) => r.result === "failed").length,
      runByCubicle: qaRows.filter((r) => r.testsRunByCubicle).length,
      failingTests: qaRows.reduce((sum, r) => sum + (r.failingTests ?? 0), 0),
    },
    decisions: {
      answered: decisionRows.filter((d) => d.outcome === "answered").length,
      dismissed: decisionRows.filter((d) => d.outcome === "dismissed").length,
      plansStarted: decisionRows.filter((d) => d.outcome === "plan started").length,
      plansChanged: decisionRows.filter((d) => d.outcome === "plan changed").length,
      waiting: decisionRows.filter((d) => d.outcome === "waiting").length,
    },
    cost: {
      totalUsd: cost.totalUsd,
      byRole: cost.byRole,
      byAgent: cost.byAgent,
      perMergedPrUsd: cost.totalUsd !== null && merged.length > 0 ? round(cost.totalUsd / merged.length) : null,
      perTaskRecorded,
      recordedPerMergedPrUsd: recordedMerged.length > 0 ? round(recordedMerged.reduce((a, b) => a + b, 0) / recordedMerged.length) : null,
      notes,
    },
    rows: { tasks: taskRows, checks: checkRows, findings: findingRows, decisions: decisionRows },
  };
}

/**
 * A task's own cost, if Cubicle recorded one. Tasks saved before Cubicle
 * counted cost per task have none, and a task with unpriced Codex turns has
 * no full cost: null for both, so the report never guesses or undercounts.
 */
export function recordedCost(task: Task): number | null {
  if (task.costUnknown) return null;
  return typeof task.costUsd === "number" && Number.isFinite(task.costUsd) ? task.costUsd : null;
}

function agentNames(state: Partial<TeamState>, events: readonly HistoryEvent[]): Map<string, { name: string; role: Role }> {
  const names = new Map<string, { name: string; role: Role }>();
  const add = (a: Agent) => names.set(a.id, { name: a.name, role: a.role });
  for (const event of events) {
    if (event.type === "agent") add(event.agent);
    if (event.type === "snapshot") event.state.agents.forEach(add);
  }
  (state.agents ?? []).forEach(add);
  return names;
}

/**
 * Each verdict once: QA's runs by their time, and each review by its check
 * and time. The same verdict sits in many saved copies of the task, so it is
 * keyed, not counted per copy.
 */
function verdicts(snapshots: readonly { task: Task }[], titleOf: (id: string) => string, inWindow: (at: number) => boolean) {
  const seen = new Set<string>();
  const checkRows: CheckRow[] = [];
  const findingRows: FindingRow[] = [];
  for (const { task } of snapshots) {
    const qa = task.qa;
    if (qa && !seen.has(`${task.id}:qa:${qa.at}`)) {
      seen.add(`${task.id}:qa:${qa.at}`);
      if (inWindow(qa.at)) {
        checkRows.push({
          taskId: task.id,
          taskTitle: titleOf(task.id),
          gate: "qa",
          at: qa.at,
          result: qa.passed ? "passed" : "failed",
          summary: qa.notes,
          testsRunByCubicle: qa.verified,
          testCommand: qa.command,
          exitCode: qa.exitCode,
          failingTests: qa.failures.length,
        });
      }
    }
    for (const gate of GATE_ORDER) {
      if (gate === "qa") continue;
      const review = task.reviews?.[gate];
      if (!review || seen.has(`${task.id}:${gate}:${review.at}`)) continue;
      seen.add(`${task.id}:${gate}:${review.at}`);
      if (!inWindow(review.at)) continue;
      checkRows.push({
        taskId: task.id,
        taskTitle: titleOf(task.id),
        gate,
        at: review.at,
        result: review.approved ? "passed" : "failed",
        summary: review.summary,
        testsRunByCubicle: null,
        testCommand: null,
        exitCode: null,
        failingTests: null,
      });
      for (const f of review.findings) {
        findingRows.push({
          taskId: task.id,
          taskTitle: titleOf(task.id),
          gate,
          at: review.at,
          severity: f.severity,
          area: f.axis,
          file: f.file,
          line: f.line ?? null,
          issue: f.issue,
          fix: f.fix ?? null,
        });
      }
    }
  }
  const order = (a: { at: number }, b: { at: number }) => a.at - b.at;
  return { checkRows: checkRows.sort(order), findingRows: findingRows.sort(order) };
}

function summarizeChecks(checkRows: readonly CheckRow[], findingRows: readonly FindingRow[], snapshots: readonly { task: Task }[]): CheckSummary[] {
  // A review approved after earlier asks for changes says so (changesAsked),
  // even when those earlier reviews aren't in the event log.
  const askedBefore = new Set<string>();
  for (const { task } of snapshots) {
    for (const gate of GATE_ORDER) {
      const review = gate === "qa" ? undefined : task.reviews?.[gate];
      if (review?.approved && review.changesAsked > 0) askedBefore.add(`${task.id}:${gate}:${review.at}`);
    }
  }
  return GATE_ORDER.flatMap((gate) => {
    const rows = checkRows.filter((r) => r.gate === gate);
    if (rows.length === 0) return [];
    const byTask = new Map<string, CheckRow[]>();
    for (const row of rows) byTask.set(row.taskId, [...(byTask.get(row.taskId) ?? []), row]);
    const firsts = [...byTask.values()].map((list) => list[0]!);
    const findings = Object.fromEntries(SEVERITIES.map((s) => [s, findingRows.filter((f) => f.gate === gate && f.severity === s).length])) as Record<ReviewSeverity, number>;
    return [
      {
        gate,
        label: GATE_LABEL[gate],
        tasks: byTask.size,
        passedFirstTime: firsts.filter((r) => r.result === "passed" && !askedBefore.has(`${r.taskId}:${gate}:${r.at}`)).length,
        sentBack: [...byTask.values()].filter((list) => list.some((r) => r.result === "failed")).length,
        sendBacks: rows.filter((r) => r.result === "failed").length,
        findings,
      },
    ];
  });
}

function decisions(items: readonly ActionItem[], events: readonly HistoryEvent[], names: Map<string, { name: string }>): DecisionRow[] {
  const all = new Map<string, ActionItem>();
  const decidedAt = new Map<string, number>();
  for (const event of events) {
    if (event.type !== "action") continue;
    all.set(event.item.id, event.item);
    if (event.item.answer !== null && !decidedAt.has(event.item.id)) decidedAt.set(event.item.id, event.at);
  }
  for (const item of items) all.set(item.id, item); // the saved state is the latest word
  return [...all.values()]
    .map((item) => ({
      id: item.id,
      askedBy: names.get(item.agentId)?.name ?? item.agentId,
      kind: item.plan ? ("plan" as const) : item.website ? ("website" as const) : ("question" as const),
      question: item.question,
      answer: item.answer === null || item.dismissed ? null : item.answer,
      outcome: outcome(item),
      askedAt: item.at,
      decidedAt: decidedAt.get(item.id) ?? null,
    }))
    .sort((a, b) => a.askedAt - b.askedAt);
}

function outcome(item: ActionItem): DecisionOutcome {
  if (item.answer === null) return "waiting";
  // You can't dismiss a plan card: Cubicle closes it when the lead shows a new plan, or when plan approval is turned off.
  if (item.plan) return item.dismissed ? "closed by Cubicle" : isGoAhead(item.answer) ? "plan started" : "plan changed";
  return item.dismissed ? "dismissed" : "answered";
}

/**
 * Spend per agent. Each saved copy of an agent carries its running total, so
 * what it spent in the period is how much that total grew within it. A total
 * that drops means a new agent took the same id (the team changed in
 * Settings), so counting starts again from zero.
 */
function costs(state: Partial<TeamState>, events: readonly HistoryEvent[], since: number | null, names: Map<string, { name: string; role: Role }>) {
  const spent = new Map<string, number>();
  const last = new Map<string, number>();
  let seenAgents = false;
  const see = (at: number, agent: Agent) => {
    seenAgents = true;
    const before = last.get(agent.id) ?? 0;
    const grew = agent.costUsd >= before ? agent.costUsd - before : agent.costUsd;
    last.set(agent.id, agent.costUsd);
    if (since === null || at >= since) spent.set(agent.id, (spent.get(agent.id) ?? 0) + grew);
    else spent.set(agent.id, spent.get(agent.id) ?? 0);
  };
  for (const event of events) {
    if (event.type === "agent") see(event.at, event.agent);
    if (event.type === "snapshot") for (const agent of event.state.agents) see(event.at, agent);
  }

  const notes: string[] = [];
  if (!seenAgents) {
    if (since !== null) {
      notes.push("Cost since a date needs the event log (.cubicle/events.jsonl), and there isn't one. Run without --since for all-time cost.");
      return { totalUsd: null, byRole: [], byAgent: [], notes };
    }
    for (const agent of state.agents ?? []) spent.set(agent.id, agent.costUsd);
  }

  const byAgent: AgentCost[] = [...spent.entries()].map(([id, usd]) => ({
    id,
    name: names.get(id)?.name ?? id,
    role: names.get(id)?.role ?? "worker",
    usd: round(usd),
  }));
  const roles: Role[] = ["lead", "worker", ...CHECKER_ROLES];
  const byRole: RoleCost[] = roles
    .filter((role) => byAgent.some((a) => a.role === role))
    .map((role) => ({ role, label: roleLabel(role), usd: round(byAgent.filter((a) => a.role === role).reduce((sum, a) => sum + a.usd, 0)) }));
  return { totalUsd: round(byAgent.reduce((sum, a) => sum + a.usd, 0)), byRole, byAgent, notes };
}

export function roleLabel(role: Role): string {
  if (role === "lead") return "Lead";
  if (role === "worker") return "Builders";
  return isChecker(role) ? checker(role).title : role;
}

function round(usd: number): number {
  return Math.round(usd * 10_000) / 10_000;
}

// ---- output ----

/** "2026-12-02 14:03 UTC": the same everywhere, whatever the machine's time zone. */
export function formatTime(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function isoTime(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

export function formatUsd(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

/** Wide enough for the longest label, "Accessibility auditor", and a gap. */
const LABEL_WIDTH = 24;

/** The report as short plain text for the terminal. */
export function formatReport(report: Report): string {
  const lines: string[] = [];
  const row = (label: string, value: string | number) => lines.push(`  ${label.padEnd(LABEL_WIDTH)}${value}`);
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  lines.push(`Cubicle report: ${report.repoName}`);
  lines.push(report.since === null ? `All time, up to ${formatTime(report.generatedAt)}` : `From ${formatTime(report.since)} to ${formatTime(report.generatedAt)}`);

  lines.push("", "Tasks");
  row("Done (merged)", report.tasks.done);
  row("Ready for you", report.tasks.readyForYou);
  row("In checks", report.tasks.inChecks);
  row("Open", report.tasks.open);

  lines.push("", "Pull requests");
  row("Opened", report.pullRequests.opened);
  row("Merged", report.pullRequests.merged);

  lines.push("", "Checks");
  if (report.checks.length === 0) lines.push("  No check has given a verdict yet.");
  for (const c of report.checks) {
    const back = c.sentBack === 0 ? "none sent back" : `${c.sentBack} sent back (${plural(c.sendBacks, "time")})`;
    const found = SEVERITIES.filter((s) => c.findings[s] > 0).map((s) => `${c.findings[s]} ${s}`);
    row(c.label, `${c.passedFirstTime} of ${plural(c.tasks, "task")} passed first time, ${back}`);
    if (c.gate !== "qa") lines.push(`  ${"".padEnd(LABEL_WIDTH)}Findings: ${found.length > 0 ? found.join(", ") : "none"}`);
  }

  lines.push("", "QA test runs");
  if (report.qa.runs === 0) lines.push("  None yet.");
  else {
    row("Runs", `${report.qa.runs} (${report.qa.passed} passed, ${report.qa.failed} failed)`);
    row("Run by Cubicle", `${report.qa.runByCubicle} of ${report.qa.runs}`);
    row("Failing tests", report.qa.failingTests);
  }

  lines.push("", "Your decisions");
  row("Questions answered", report.decisions.answered);
  row("Questions dismissed", report.decisions.dismissed);
  row("Plans started", report.decisions.plansStarted);
  row("Plans changed", report.decisions.plansChanged);
  row("Still waiting", report.decisions.waiting);

  lines.push("", "Cost");
  const { cost } = report;
  if (cost.totalUsd === null) lines.push("  Not known for this period.");
  else {
    row("Total", formatUsd(cost.totalUsd));
    for (const r of cost.byRole) row(r.label, formatUsd(r.usd));
    row(
      "Per merged PR",
      cost.perMergedPrUsd === null ? "no PRs merged" : `${formatUsd(cost.perMergedPrUsd)} (all spend / ${plural(report.pullRequests.merged, "merged PR")})`,
    );
  }
  if (cost.perTaskRecorded) {
    const priced = report.rows.tasks.filter((t) => t.costUsd !== null).sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0));
    if (cost.recordedPerMergedPrUsd !== null) row("Recorded per PR", `${formatUsd(cost.recordedPerMergedPrUsd)} (average of merged tasks)`);
    lines.push("  Per task:");
    for (const t of priced.slice(0, 10)) lines.push(`    ${formatUsd(t.costUsd ?? 0).padEnd(10)}${t.title}`);
    if (priced.length > 10) lines.push(`    and ${priced.length - 10} more (see --json or --csv)`);
  }

  if (cost.notes.length > 0) lines.push("", "Notes", ...cost.notes.map((n) => `  ${n}`));
  return `${lines.join("\n")}\n`;
}

/** The audit export: one CSV file each for tasks, checks, findings, decisions and costs. */
export function reportCsvFiles(report: Report): { name: string; content: string }[] {
  const { rows, cost } = report;
  const costRows: CsvCell[][] = [];
  if (cost.totalUsd !== null) costRows.push(["total", "", "All spend", "", cost.totalUsd, ""]);
  for (const r of cost.byRole) costRows.push(["role", r.role, r.label, r.role, r.usd, ""]);
  for (const a of cost.byAgent) costRows.push(["agent", a.id, a.name, a.role, a.usd, ""]);
  for (const t of rows.tasks) costRows.push(["task", t.id, t.title, "", t.costUsd, t.costUsd === null ? "not recorded" : ""]);
  if (cost.perMergedPrUsd !== null) costRows.push(["per merged PR", "", "All spend divided by merged PRs", "", cost.perMergedPrUsd, ""]);
  if (cost.totalUsd === null) costRows.push(["total", "", "All spend", "", null, "not known for this period"]);

  return [
    {
      name: "tasks.csv",
      content: toCsv(
        ["id", "title", "status", "assignee", "branch", "pr_url", "created_at", "updated_at", "pr_opened_at", "merged_at", "cost_usd", "description"],
        rows.tasks.map((t) => [t.id, t.title, t.status, t.assignee, t.branch, t.prUrl, isoTime(t.createdAt), isoTime(t.updatedAt), isoTime(t.prOpenedAt), isoTime(t.mergedAt), t.costUsd, t.description]),
      ),
    },
    {
      name: "checks.csv",
      content: toCsv(
        ["task_id", "task_title", "check", "at", "result", "summary", "tests_run_by_cubicle", "test_command", "exit_code", "failing_tests"],
        rows.checks.map((c) => [c.taskId, c.taskTitle, c.gate, isoTime(c.at), c.result, c.summary, c.testsRunByCubicle, c.testCommand, c.exitCode, c.failingTests]),
      ),
    },
    {
      name: "findings.csv",
      content: toCsv(
        ["task_id", "task_title", "check", "at", "severity", "area", "file", "line", "issue", "fix"],
        rows.findings.map((f) => [f.taskId, f.taskTitle, f.gate, isoTime(f.at), f.severity, f.area, f.file, f.line, f.issue, f.fix]),
      ),
    },
    {
      name: "decisions.csv",
      content: toCsv(
        ["id", "asked_by", "kind", "question", "answer", "outcome", "asked_at", "decided_at"],
        rows.decisions.map((d) => [d.id, d.askedBy, d.kind, d.question, d.answer, d.outcome, isoTime(d.askedAt), isoTime(d.decidedAt)]),
      ),
    },
    { name: "costs.csv", content: toCsv(["scope", "id", "name", "role", "usd", "note"], costRows) },
  ];
}
