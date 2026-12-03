// The wording and small rules shared by the evidence comment on a pull request
// and the UI's "Why merge?" panel, so the two never disagree. Pure.
import type { AuditGate } from "./checkers.js";
import type { ActionItem, CheckGate, CodeReview, ReviewSeverity, Role } from "./types.js";

/** Why a check isn't on a task's route at all (QA and review always are). */
export const NOT_NEEDED: Record<CheckGate, string> = {
  qa: "",
  security: "low risk",
  accessibility: "no UI changes found",
  performance: "nothing found that could slow things down",
  review: "",
};

const SEVERITIES: ReviewSeverity[] = ["critical", "required", "optional", "nit"];

/** The role's spend, in the order the work happened. */
export const COST_ROLES: { role: Role; label: string }[] = [
  { role: "worker", label: "builder" },
  { role: "qa", label: "QA" },
  { role: "security", label: "security" },
  { role: "accessibility", label: "accessibility" },
  { role: "performance", label: "performance" },
  { role: "reviewer", label: "review" },
];

/** "2 required, 1 nit", or "none". */
export function severityCounts(review: Pick<CodeReview, "findings">): string {
  const parts = SEVERITIES.flatMap((s) => {
    const n = review.findings.filter((f) => f.severity === s).length;
    if (n === 0) return [];
    return [`${n} ${s === "nit" && n > 1 ? "nits" : s}`];
  });
  return parts.length > 0 ? parts.join(", ") : "none";
}

/** Your answer to the latest question card about each of a task's checks. */
export function settledChecks(items: ActionItem[], taskId: string): Partial<Record<AuditGate, string>> {
  const settled: Partial<Record<AuditGate, string>> = {};
  for (const item of items) {
    const about = item.escalation;
    if (about?.taskId === taskId && item.answer !== null && !item.dismissed) settled[about.gate] = item.answer;
  }
  return settled;
}
