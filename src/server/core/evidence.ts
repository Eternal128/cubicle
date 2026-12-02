// What Cubicle checked, written for the person reviewing the pull request on
// GitHub: the plan, each check and what it found, and what the task cost.
// It goes on the PR as one comment that Cubicle keeps up to date, and on the
// task for a branch with no PR. Pure, so it's unit-tested.
import type { AuditGate } from "../../shared/checkers.js";
import type { ActionItem, CheckGate, CodeReview, ReviewSeverity, Role, Task } from "../../shared/types.js";
import { GATE_ORDER } from "../../shared/checkers.js";
import { CUBICLE_MARKER } from "./review.js";
import { BLOCKING, GATE_LABEL, RISK_LABEL, findingLine } from "./spec.js";

/** Hidden in the evidence comment, so Cubicle finds it again to update it instead of posting another. */
export const EVIDENCE_MARKER = "<!-- cubicle:check-evidence -->";

export interface EvidenceInput {
  task: Pick<Task, "title" | "spec" | "checks" | "qa" | "reviews" | "costUsd" | "turns" | "costByRole">;
  /** Who built it. */
  builder?: string | null;
  /** Who ran each check, when known. */
  checkers?: Partial<Record<CheckGate, string>>;
  /** Checks you settled from a question card, with your answer. */
  settled?: Partial<Record<AuditGate, string>>;
}

/** Why a check isn't on a task's route at all (QA and review always are). */
const NOT_NEEDED: Record<CheckGate, string> = {
  qa: "",
  security: "low risk",
  accessibility: "no UI changes found",
  performance: "nothing found that could slow things down",
  review: "",
};

const SEVERITIES: ReviewSeverity[] = ["critical", "required", "optional", "nit"];

/** The role's spend, in the order the work happened. */
const COST_ROLES: { role: Role; label: string }[] = [
  { role: "worker", label: "builder" },
  { role: "qa", label: "QA" },
  { role: "security", label: "security" },
  { role: "accessibility", label: "accessibility" },
  { role: "performance", label: "performance" },
  { role: "reviewer", label: "review" },
];

/** Agent text on one line, cut short: it goes in a list. */
function oneLine(text: string, max = 300): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function usd(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** "2 required, 1 nit", or "none". */
export function severityCounts(review: Pick<CodeReview, "findings">): string {
  const parts = SEVERITIES.flatMap((s) => {
    const n = review.findings.filter((f) => f.severity === s).length;
    if (n === 0) return [];
    return [`${n} ${s === "nit" && n > 1 ? "nits" : s}`];
  });
  return parts.length > 0 ? parts.join(", ") : "none";
}

/**
 * You sent the check back from a question card: `human` on the review, added by
 * the review-escalation change (PR #80). Read defensively so this works before
 * and after that change lands.
 * TODO: read review.human directly once PR #80 is on main.
 */
function sentBack(review: CodeReview): { note?: string } | null {
  const human: unknown = (review as CodeReview & { human?: unknown }).human;
  if (!human || typeof human !== "object") return null;
  const note: unknown = (human as { note?: unknown }).note;
  return typeof note === "string" && note.trim() ? { note } : {};
}

function qaSection(input: EvidenceInput, status: string, note: string | undefined): string[] {
  const qa = input.task.qa;
  const who = input.checkers?.qa;
  const head = `### QA: ${status}${who && status !== "skipped" ? ` (${who})` : ""}`;
  if (status === "skipped") return [head, note ? `${note}.` : "Nobody is hired for QA."];
  if (!qa) return [head, "No result recorded."];
  const lines = [head];
  lines.push(
    qa.verified && qa.command
      ? `Cubicle ran \`${qa.command}\` itself: exit code ${qa.exitCode ?? "none (it was stopped)"}.`
      : "Cubicle had no test command to run, so this rests on QA's word.",
  );
  lines.push(qa.testsAdded.length > 0 ? `Tests added: ${qa.testsAdded.map((t) => `\`${t}\``).join(", ")}.` : "Tests added: none.");
  if (qa.notes.trim()) lines.push(`QA's notes: ${oneLine(qa.notes)}`);
  return lines;
}

function auditSection(input: EvidenceInput, gate: AuditGate, status: string, note: string | undefined): string[] {
  const review = input.task.reviews?.[gate];
  const who = input.checkers?.[gate];
  const head = `### ${GATE_LABEL[gate]}: ${status}${who && status !== "skipped" ? ` (${who})` : ""}`;
  if (status === "skipped") return [head, note ? `${note}.` : `Nobody is hired for ${GATE_LABEL[gate].toLowerCase()}.`];
  if (!review) return [head, "No verdict recorded."];
  const blocking = review.findings.filter((f) => BLOCKING.includes(f.severity));
  const lines = [head];
  lines.push(`Verdict: ${review.approved ? "approved" : "changes requested"}. ${oneLine(review.summary)}`);
  lines.push(`Findings: ${severityCounts(review)}.`);
  if (blocking.length > 0) lines.push("", "Blocking findings:", ...blocking.map((f) => `- ${oneLine(findingLine(f), 500)}`), "");
  const settled = input.settled?.[gate];
  if (settled !== undefined) lines.push(`You answered a question card about this check: "${oneLine(settled, 200)}".`);
  const human = sentBack(review);
  if (human) lines.push(`You sent it back to the builder from a question card${human.note ? `: "${oneLine(human.note, 200)}"` : "."}`);
  // A git commit id is shortened, as GitHub shows it; anything else is shown whole.
  lines.push(`Covers commit \`${/^[0-9a-f]{40}$/.test(review.commit) ? review.commit.slice(0, 7) : review.commit}\`.`);
  return lines;
}

function costSection(task: EvidenceInput["task"]): string[] {
  if (task.costUsd === undefined) return ["### Cost", "No turns counted toward this task yet."];
  const split = COST_ROLES.flatMap(({ role, label }) => {
    const n = task.costByRole?.[role];
    return n === undefined ? [] : [`${label} ${usd(n)}`];
  });
  const turns = task.turns ?? 0;
  return [
    "### Cost",
    `${usd(task.costUsd)} in all${split.length > 0 ? `: ${split.join(", ")}` : ""}, over ${turns} turn${turns === 1 ? "" : "s"}.`,
    "Planning by the lead isn't counted here.",
  ];
}

/** The evidence, in Markdown, as a reviewer on GitHub reads it. */
export function checkEvidence(input: EvidenceInput): string {
  const { task } = input;
  const spec = task.spec;
  const plan = spec
    ? [
        `Goal: ${oneLine(spec.goal, 500)}`,
        "",
        `Risk: **${spec.risk}**${spec.riskReasons.length > 0 ? ` (${spec.riskReasons.map((r) => RISK_LABEL[r]).join(", ")})` : ""}.${spec.raisedBecause ? ` ${spec.raisedBecause}` : ""}`,
      ]
    : ["This task has no spec, so there was no plan to check it against."];

  const steps = new Map((task.checks ?? []).map((c) => [c.gate, c]));
  const checks = GATE_ORDER.flatMap((gate) => {
    const step = steps.get(gate);
    if (!step) return [];
    const section = gate === "qa" ? qaSection(input, step.status, step.note) : auditSection(input, gate, step.status, step.note);
    return [...section, ""];
  });
  const notNeeded = GATE_ORDER.filter((g) => !steps.has(g) && NOT_NEEDED[g]).map((g) => `${GATE_LABEL[g]} (${NOT_NEEDED[g]})`);

  return [
    "## What Cubicle checked",
    "",
    `Before this pull request reached you, Cubicle checked "${oneLine(task.title, 200)}"${input.builder ? `, built by ${input.builder}` : ""}. This comment is kept up to date.`,
    "",
    "### Plan",
    ...plan,
    "",
    ...(checks.length > 0 ? checks : ["No checks ran on this task.", ""]),
    ...(notNeeded.length > 0 ? [`Not needed for this change: ${notNeeded.join(", ")}.`, ""] : []),
    ...costSection(task),
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The comment as posted: the evidence, with the markers that keep it out of the review loop and let Cubicle find it again. */
export function evidenceComment(text: string): string {
  return `${text}\n\n${EVIDENCE_MARKER} ${CUBICLE_MARKER}`;
}

/**
 * The check a question card was about, when it was one a check and its builder
 * couldn't settle: `escalation` on an action item, added by the
 * review-escalation change (PR #80). Read defensively so this works before and
 * after that change lands.
 * TODO: read item.escalation directly once PR #80 is on main.
 */
export function escalationOf(item: ActionItem): { taskId: string; gate: AuditGate } | null {
  const about: unknown = (item as ActionItem & { escalation?: unknown }).escalation;
  if (!about || typeof about !== "object") return null;
  const { taskId, gate } = about as { taskId?: unknown; gate?: unknown };
  if (typeof taskId !== "string" || typeof gate !== "string" || gate === "qa" || !(GATE_ORDER as readonly string[]).includes(gate)) return null;
  return { taskId, gate: gate as AuditGate };
}

/** Your answer to the latest question card about each of a task's checks. */
export function settledChecks(items: ActionItem[], taskId: string): Partial<Record<AuditGate, string>> {
  const settled: Partial<Record<AuditGate, string>> = {};
  for (const item of items) {
    const about = escalationOf(item);
    if (about?.taskId === taskId && item.answer !== null && !item.dismissed) settled[about.gate] = item.answer;
  }
  return settled;
}
