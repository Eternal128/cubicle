// The checks' evidence a reviewer reads on GitHub: the plan, each check, the cost.
import { describe, expect, it } from "vitest";
import { checkEvidence, escalationOf, EVIDENCE_MARKER, evidenceComment, severityCounts, settledChecks } from "../../src/server/core/evidence.js";
import { CUBICLE_MARKER, isActionable } from "../../src/server/core/review.js";
import { commentWith } from "../../src/server/workspace/git.js";
import type { ActionItem, CodeReview, QaResult, ReviewFinding, Task, TaskSpec } from "../../src/shared/types.js";

const spec: TaskSpec = {
  goal: "People can sign in with a magic link",
  acceptance: ["A link arrives", "It signs you in"],
  edgeCases: [],
  risk: "high",
  riskReasons: ["auth"],
  files: [],
  rules: [],
  raisedBecause: 'Raised to high risk: "sign in" (sign-in and access).',
};
const qa: QaResult = {
  passed: true,
  command: "npm test",
  exitCode: 0,
  output: "ok",
  verified: true,
  testsAdded: ["test/magic-link.test.ts"],
  notes: "Covered an expired link.",
  failures: [],
  at: 1,
};
const required: ReviewFinding = { severity: "required", axis: "security", file: "src/auth.ts", line: 9, issue: "The token never expires.", fix: "Expire it after 15 minutes." };
const nit: ReviewFinding = { severity: "nit", axis: "readability", file: "src/auth.ts", issue: "`t` could be `token`." };
const review = (over: Partial<CodeReview> = {}): CodeReview => ({
  approved: true,
  summary: "Does what the spec asks.",
  findings: [nit],
  doneWell: ["Small."],
  commit: "0123456789abcdef0123456789abcdef01234567",
  changesAsked: 0,
  at: 1,
  ...over,
});
const task = (over: Partial<Task> = {}): Pick<Task, "title" | "spec" | "checks" | "qa" | "reviews" | "costUsd" | "turns" | "costByRole"> => ({
  title: "Add magic link sign-in",
  spec,
  qa,
  checks: [
    { gate: "qa", status: "passed", note: "`npm test` passed" },
    { gate: "security", status: "skipped" },
    { gate: "review", status: "passed", note: "Approved" },
  ],
  reviews: { review: review() },
  costUsd: 0.84,
  turns: 5,
  costByRole: { worker: 0.52, qa: 0.12, reviewer: 0.2 },
  ...over,
});

describe("checkEvidence", () => {
  it("gives the plan: the goal, the risk and why", () => {
    const text = checkEvidence({ task: task(), builder: "Ada" });
    expect(text).toMatch(/^## What Cubicle checked/);
    expect(text).toContain('Cubicle checked "Add magic link sign-in", built by Ada.');
    expect(text).toContain("Goal: People can sign in with a magic link");
    expect(text).toContain('Risk: **high** (sign-in and access). Raised to high risk: "sign in" (sign-in and access).');
  });

  it("says what QA's run was: the command Cubicle ran itself, its exit code, and the tests added", () => {
    const text = checkEvidence({ task: task(), checkers: { qa: "Margaret" } });
    expect(text).toContain("### QA: passed (Margaret)");
    expect(text).toContain("Cubicle ran `npm test` itself: exit code 0.");
    expect(text).toContain("Tests added: `test/magic-link.test.ts`.");
    expect(text).toContain("QA's notes: Covered an expired link.");
  });

  it("says when QA's word is all there is", () => {
    const text = checkEvidence({ task: task({ qa: { ...qa, command: null, exitCode: null, verified: false, testsAdded: [] } }) });
    expect(text).toContain("Cubicle had no test command to run, so this rests on QA's word.");
    expect(text).toContain("Tests added: none.");
  });

  it("gives each auditor's and the reviewer's verdict, summary, findings by severity, and the commit it covers", () => {
    const text = checkEvidence({ task: task(), checkers: { review: "Edsger" } });
    expect(text).toContain("### Review: passed (Edsger)");
    expect(text).toContain("Verdict: approved. Does what the spec asks.");
    expect(text).toContain("Findings: 1 nit.");
    expect(text).not.toContain("Blocking findings");
    expect(text).toContain("Covers commit `0123456`.");
  });

  it("lists blocking findings in full", () => {
    const reviews = { security: review({ approved: false, summary: "One hole.", findings: [required, nit, nit] }) };
    const checks = [{ gate: "security" as const, status: "passed" as const, note: "You passed it as it is" }];
    const text = checkEvidence({ task: task({ reviews, checks }), settled: { security: "Ship as is" } });
    expect(text).toContain("### Security: passed");
    expect(text).toContain("Verdict: changes requested. One hole.");
    expect(text).toContain("Findings: 1 required, 2 nits.");
    expect(text).toContain("Blocking findings:\n- required · security · src/auth.ts:9: The token never expires. Fix: Expire it after 15 minutes.");
    expect(text).toContain('You answered a question card about this check: "Ship as is".');
  });

  it("says a check was sent back from a question card, with what you said (PR #80's review.human)", () => {
    const sentBack = { ...review({ approved: false, findings: [required] }), human: { note: "Fix the expiry first" } } as CodeReview;
    const text = checkEvidence({ task: task({ reviews: { review: sentBack } }) });
    expect(text).toContain('You sent it back to the builder from a question card: "Fix the expiry first"');
  });

  it("includes skipped checks and why, and the checks this change didn't need", () => {
    const text = checkEvidence({ task: task() });
    expect(text).toContain("### Security: skipped\nNobody is hired for security.");
    expect(text).toContain("Not needed for this change: Accessibility (no UI changes found), Performance (nothing found that could slow things down).");
    const later = checkEvidence({ task: task({ checks: [{ gate: "qa", status: "skipped", note: "Nobody is hired for QA any more" }] }) });
    expect(later).toContain("### QA: skipped\nNobody is hired for QA any more.");
    const lowRisk = checkEvidence({ task: task({ spec: { ...spec, risk: "low", riskReasons: [], raisedBecause: undefined }, checks: [{ gate: "qa", status: "passed" }] }) });
    expect(lowRisk).toContain("Not needed for this change: Security (low risk), Accessibility");
  });

  it("gives the cost: the total, split between the builder and each check, and the turns", () => {
    const text = checkEvidence({ task: task() });
    expect(text).toContain("### Cost\n$0.84 in all: builder $0.52, QA $0.12, review $0.20, over 5 turns.");
    expect(checkEvidence({ task: task({ costUsd: undefined, turns: undefined, costByRole: undefined }) })).toContain("No turns counted toward this task yet.");
  });

  it("puts agents' text on one line, and copes with a task with no spec", () => {
    const text = checkEvidence({ task: task({ spec: undefined, reviews: { review: review({ summary: "Line one.\n\n## Line two" }) } }) });
    expect(text).toContain("no spec");
    expect(text).toContain("Verdict: approved. Line one. ## Line two");
  });
});

describe("the evidence comment", () => {
  it("carries both markers, so the review loop skips it and Cubicle finds it again", () => {
    const body = evidenceComment("## What Cubicle checked");
    expect(body).toContain(EVIDENCE_MARKER);
    expect(body).toContain(CUBICLE_MARKER);
    expect(isActionable({ id: "c1", author: "you", bot: false, kind: "comment", body })).toBe(false);
  });

  it("finds the comment to edit in GitHub's list of comments", () => {
    const comments = [
      { id: 1, body: "Looks good" },
      { id: 2, body: `Old evidence\n\n${EVIDENCE_MARKER} ${CUBICLE_MARKER}` },
      { id: 3, body: `Newer\n${EVIDENCE_MARKER}` },
    ];
    expect(commentWith(comments, EVIDENCE_MARKER)).toBe(2);
    expect(commentWith([{ id: 1, body: null }], EVIDENCE_MARKER)).toBeNull();
    expect(commentWith({ message: "Not Found" }, EVIDENCE_MARKER)).toBeNull();
  });
});

describe("severityCounts", () => {
  it("counts findings by severity, most serious first", () => {
    expect(severityCounts({ findings: [nit, required, { ...required, severity: "critical" }, { ...nit, severity: "optional" }] })).toBe("1 critical, 1 required, 1 optional, 1 nit");
    expect(severityCounts({ findings: [] })).toBe("none");
  });
});

describe("questions the human settled (PR #80's escalation)", () => {
  const item = (over: Partial<ActionItem> & { escalation?: unknown }): ActionItem => ({ id: "a", agentId: "edsger", question: "?", answer: null, at: 1, ...over }) as ActionItem;

  it("reads which task and check a card was about, and ignores anything else", () => {
    expect(escalationOf(item({ escalation: { taskId: "task_1", gate: "review" } }))).toEqual({ taskId: "task_1", gate: "review" });
    expect(escalationOf(item({}))).toBeNull();
    expect(escalationOf(item({ escalation: { taskId: "task_1", gate: "qa" } }))).toBeNull();
    expect(escalationOf(item({ escalation: { taskId: 3, gate: "review" } }))).toBeNull();
  });

  it("keeps the latest answer per check, skipping open and dismissed cards", () => {
    const items = [
      item({ answer: "Send it back", escalation: { taskId: "task_1", gate: "review" } }),
      item({ answer: "Ship as is", escalation: { taskId: "task_1", gate: "review" } }),
      item({ answer: null, escalation: { taskId: "task_1", gate: "security" } }),
      item({ answer: "", dismissed: true, escalation: { taskId: "task_1", gate: "performance" } }),
      item({ answer: "Ship as is", escalation: { taskId: "task_2", gate: "accessibility" } }),
    ];
    expect(settledChecks(items, "task_1")).toEqual({ review: "Ship as is" });
  });
});
