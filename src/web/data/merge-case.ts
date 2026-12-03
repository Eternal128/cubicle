// The case for merging one task, shaped for the "Why merge?" panel: the plan,
// each acceptance line, QA, each auditor and the cost. A missing piece is a
// sentence saying what is missing, never a blank. Pure, so it's unit-tested.
import { type AuditGate, GATE_ORDER } from "../../shared/checkers.js";
import { COST_ROLES, NOT_NEEDED, settledChecks, severityCounts } from "../../shared/evidence-words.js";
import type { ActionItem, CheckGate, CheckStep, ReviewFinding, Task } from "../../shared/types.js";
import { usd } from "../ui/time.js";

export const GATE_NAME: Record<CheckGate, string> = {
  qa: "QA",
  security: "Security",
  accessibility: "Accessibility",
  performance: "Performance",
  review: "Review",
};

const STATUS: Record<CheckStep["status"], string> = {
  skipped: "Skipped",
  pending: "Waiting to run",
  running: "Running now",
  passed: "Passed",
  failed: "Failed",
};

export interface Criterion {
  number: number;
  text: string;
  state: "met" | "unmet" | "unanswered";
  verdict: string;
  evidence: string;
}

export interface QaCase {
  status: string | null;
  /** Set when there's something missing to say. */
  message: string | null;
  result: {
    verdict: string;
    verified: boolean;
    verification: string;
    command: string;
    exitCode: string;
    testsAdded: string[];
    notes: string;
    failures: { test: string; reason: string }[];
  } | null;
}

export interface AuditCase {
  gate: AuditGate;
  label: string;
  status: string | null;
  message: string | null;
  verdict: string | null;
  summary: string | null;
  counts: string | null;
  findings: ReviewFinding[];
  /** What you did about this check from a question card. */
  yourPart: string[];
}

export interface CostCase {
  total: string;
  roles: { label: string; amount: string }[];
  note: string | null;
}

export interface MergeCaseData {
  goal: string | null;
  noSpec: string | null;
  risk: string | null;
  edgeCases: string[];
  criteria: Criterion[];
  qa: QaCase;
  audits: AuditCase[];
  cost: CostCase;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

function criteria(task: Task): Criterion[] {
  const answers = new Map((task.build?.criteria ?? []).map((c) => [c.criterion, c]));
  return (task.spec?.acceptance ?? []).map((text, i) => {
    const answer = answers.get(i + 1);
    const base = { number: i + 1, text };
    if (!answer) return { ...base, state: "unanswered", verdict: "Not answered", evidence: "The builder didn't answer this one." };
    return {
      ...base,
      state: answer.met ? "met" : "unmet",
      verdict: answer.met ? "Met" : "Not met",
      evidence: answer.evidence.trim() || "The builder gave no evidence.",
    };
  });
}

/** Why there's no result to show for a check. */
function missing(task: Task, gate: CheckGate, step: CheckStep | undefined, none: string): string {
  const name = gate === "qa" || gate === "review" ? GATE_NAME[gate] : `The ${gate} check`;
  if (!step) {
    if (!task.checks?.length) return gate === "qa" ? "QA hasn't run yet." : "No checks ran on this task.";
    return NOT_NEEDED[gate] ? `Not needed for this change: ${NOT_NEEDED[gate]}.` : `${name} didn't run on this task.`;
  }
  if (step.status === "skipped") return step.note ? sentence(step.note) : `Nobody is hired for ${gate === "qa" ? "QA" : gate}.`;
  if (step.status === "pending" || step.status === "running") return `${name} hasn't run yet.`;
  return none;
}

function qaCase(task: Task): QaCase {
  const step = task.checks?.find((c) => c.gate === "qa");
  const status = step ? STATUS[step.status] : null;
  const qa = task.qa;
  if (!qa || step?.status === "skipped") return { status, message: missing(task, "qa", step, "No result recorded."), result: null };
  const verified = qa.verified && qa.command !== null;
  return {
    status,
    message: null,
    result: {
      verdict: qa.passed ? "Passed" : "Found problems",
      verified,
      verification: verified
        ? "Verified: Cubicle ran the tests itself."
        : "Not verified by Cubicle: it had no test result of its own, so this rests on QA's word.",
      command: qa.command ?? "None",
      exitCode: qa.exitCode === null ? (verified ? "None (the run was stopped)" : "None") : String(qa.exitCode),
      testsAdded: qa.testsAdded,
      notes: qa.notes.trim(),
      failures: qa.failures,
    },
  };
}

function auditCase(task: Task, gate: AuditGate, settled: string | undefined): AuditCase {
  const step = task.checks?.find((c) => c.gate === gate);
  const review = step?.status === "skipped" ? undefined : task.reviews?.[gate];
  const yourPart: string[] = [];
  if (settled !== undefined) yourPart.push(`You answered a question card about this check: "${settled}".`);
  const note = review?.human?.note?.trim();
  if (review?.human) yourPart.push(`You sent it back to the builder from a question card${note ? `: "${note}"` : "."}`);
  return {
    gate,
    label: GATE_NAME[gate],
    status: step ? STATUS[step.status] : null,
    message: review ? null : missing(task, gate, step, "No verdict recorded."),
    verdict: review ? (review.approved ? "Approved" : "Changes requested") : null,
    summary: review?.summary.trim() || null,
    counts: review ? capital(severityCounts(review)) : null,
    findings: review?.findings ?? [],
    yourPart,
  };
}

function costCase(task: Task): CostCase {
  const roles = COST_ROLES.flatMap(({ role, label }) => {
    const n = task.costByRole?.[role];
    return n === undefined ? [] : [{ label: capital(label), amount: usd(n) }];
  });
  const turns = task.turns ?? 0;
  const over = `over ${turns} turn${turns === 1 ? "" : "s"}`;
  // Codex reports tokens, not a price: say the cost is unknown, never $0.
  if (task.costUnknown) {
    const priced = roles.length > 0;
    return {
      total: priced ? `At least ${usd(task.costUsd ?? 0)} ${over}` : `Unknown, ${over}`,
      roles,
      note: "Some turns ran on Codex, which reports tokens, not a price, so that part is unknown.",
    };
  }
  if (task.costUsd === undefined) return { total: "No turns counted toward this task yet", roles, note: null };
  return { total: `${usd(task.costUsd)} ${over}`, roles, note: null };
}

export function mergeCase(task: Task, actionItems: ActionItem[]): MergeCaseData {
  const spec = task.spec;
  const settled = settledChecks(actionItems, task.id);
  return {
    goal: spec?.goal ?? null,
    noSpec: spec ? null : "This task has no spec, so there was no plan to check it against.",
    risk: spec ? `${spec.risk === "high" ? "High" : "Low"} risk${spec.raisedBecause ? `. ${spec.raisedBecause}` : ""}` : null,
    edgeCases: spec?.edgeCases ?? [],
    criteria: criteria(task),
    qa: qaCase(task),
    audits: GATE_ORDER.filter((g): g is AuditGate => g !== "qa").map((g) => auditCase(task, g, settled[g])),
    cost: costCase(task),
  };
}
