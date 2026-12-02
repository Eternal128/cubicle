// When a check and a builder can't settle it between them, the human decides.
// Two cases: a check keeps asking for changes (each round costs a builder's
// and a checker's turn, and two models can disagree forever), or everything
// it asks for is outside the task (a problem that was already there, which
// the builder shouldn't fix in this PR). Pure, so it's unit-tested.
import type { AuditGate } from "../../shared/checkers.js";
import type { Choice, CodeReview, ReviewFinding } from "../../shared/types.js";
import { BLOCKING, GATE_LABEL, findingLine } from "./spec.js";

/** How many times a check sends a task back before the next request asks the human instead. */
export const MAX_SEND_BACKS = 2;

export type EscalationReason = "outside" | "repeated";

/** Blocking findings the builder should fix in this task. */
export function toFix(findings: ReviewFinding[]): ReviewFinding[] {
  return findings.filter((f) => BLOCKING.includes(f.severity) && !f.outsideTask);
}

/** Blocking findings about something outside this task: for the human, not the builder. */
export function outsideFindings(findings: ReviewFinding[]): ReviewFinding[] {
  return findings.filter((f) => BLOCKING.includes(f.severity) && f.outsideTask);
}

/** Why a request for changes goes to the human instead of the builder, or null when it goes back as usual. */
export function escalationReason(review: Pick<CodeReview, "approved" | "findings" | "changesAsked">): EscalationReason | null {
  if (review.approved) return null;
  if (toFix(review.findings).length === 0) return "outside";
  if (review.changesAsked > MAX_SEND_BACKS) return "repeated";
  return null;
}

/** The question card's answers. */
export const ESCALATION_SHIP = "Ship as is";
export const ESCALATION_SEND_BACK = "Send it back";
export const ESCALATION_FOLLOW_UP = "Make it a follow-up";

export function escalationOptions(reason: EscalationReason, builder: string, lead: string): Choice[] {
  return [
    { label: ESCALATION_SHIP, description: "The check passes as it is, and the pull request comes to you" },
    {
      label: ESCALATION_SEND_BACK,
      description: reason === "outside" ? `${builder} fixes it in this pull request after all` : `${builder} has one more go at it`,
    },
    {
      label: ESCALATION_FOLLOW_UP,
      description: `The check passes, and ${lead} writes a new task for what's left`,
      ...(reason === "outside" ? { recommended: true } : {}),
    },
  ];
}

export type EscalationAnswer = "ship" | "follow_up" | "send_back";

/** The human's answer. A choice, a plain yes or no, or their own words: anything else goes back to the builder with what they said. */
export function readEscalationAnswer(answer: string): EscalationAnswer {
  const a = answer.trim().toLowerCase().replace(/[.!]+$/, "");
  if (a === ESCALATION_SHIP.toLowerCase() || /^(ship|ship it|accept|accept it|let it through|merge it)$/.test(a)) return "ship";
  if (a === ESCALATION_FOLLOW_UP.toLowerCase() || /^(follow[- ]?up|make a follow[- ]?up( task)?|new task|later)$/.test(a)) return "follow_up";
  return "send_back";
}

/** The card's question: who, what, how many times, and the findings in question. */
export function escalationQuestion(input: {
  reason: EscalationReason;
  checker: string;
  gate: AuditGate;
  builder: string;
  title: string;
  review: Pick<CodeReview, "findings" | "changesAsked">;
}): string {
  const { reason, checker, gate, builder, title, review } = input;
  const shown = reason === "outside" ? outsideFindings(review.findings) : toFix(review.findings);
  const head =
    reason === "outside"
      ? `${checker} (${GATE_LABEL[gate]}) found ${shown.length === 1 ? "a problem" : "problems"} in "${title}" that ${shown.length === 1 ? "is" : "are"} outside this task, so it didn't go back to ${builder}. What now?`
      : `${checker} (${GATE_LABEL[gate]}) has asked ${builder} for changes to "${title}" ${review.changesAsked} times, and still isn't satisfied. What now?`;
  const lines = shown.slice(0, 3).map((f) => `- ${findingLine(f)}`);
  const more = shown.length > 3 ? [`- and ${shown.length - 3} more`] : [];
  return [head, ...lines, ...more].join("\n");
}
