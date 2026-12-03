// Edge cases for the "Why merge?" case beyond the builder's own tests.
import { describe, expect, it } from "vitest";
import { settledChecks, severityCounts } from "../../src/shared/evidence-words.js";
import type { ActionItem, CodeReview, Task } from "../../src/shared/types.js";
import { mergeCase } from "../../src/web/data/merge-case.js";

const base = (over: Partial<Task> = {}): Task => ({
  id: "task_1",
  title: "T",
  description: "",
  status: "review",
  assigneeId: "ada",
  branch: "feat/x",
  prUrl: "https://github.com/a/b/pull/4",
  note: null,
  createdAt: 1,
  updatedAt: 1,
  spec: { goal: "G", acceptance: ["One", "Two"], edgeCases: ["Edge"], risk: "low", riskReasons: [], files: [], rules: [] },
  ...over,
});

const item = (over: Partial<ActionItem>): ActionItem => ({ id: "i", agentId: "e", question: "?", answer: "ok", at: 1, escalation: { taskId: "task_1", gate: "review" }, ...over });

describe("merge case edges", () => {
  it("never leaves evidence blank", () => {
    const t = base({ build: { summary: "", tested: { commands: [] }, criteria: [{ criterion: 1, met: true, evidence: "   " }] } });
    expect(mergeCase(t, []).criteria[0].evidence).toBe("The builder gave no evidence.");
  });

  it("keeps very long evidence whole for the panel to wrap", () => {
    const long = "x".repeat(5000);
    const t = base({ build: { summary: "", tested: { commands: [] }, criteria: [{ criterion: 2, met: true, evidence: long }] } });
    const c = mergeCase(t, []).criteria;
    expect(c[1].evidence).toBe(long);
    expect(c[0].state).toBe("unanswered");
  });

  it("ignores answers for criteria the spec doesn't have", () => {
    const t = base({ build: { summary: "", tested: { commands: [] }, criteria: [{ criterion: 3, met: true, evidence: "x" }, { criterion: 0, met: true, evidence: "y" }] } });
    expect(mergeCase(t, []).criteria.map((c) => c.state)).toEqual(["unanswered", "unanswered"]);
  });

  it("shows criteria as unanswered when there is no build report at all", () => {
    expect(mergeCase(base(), []).criteria.map((c) => c.state)).toEqual(["unanswered", "unanswered"]);
  });

  it("shows the spec's edge cases and risk, and none for a missing spec", () => {
    const c = mergeCase(base(), []);
    expect(c.edgeCases).toEqual(["Edge"]);
    expect(c.risk).toMatch(/^Low risk/);
    const none = mergeCase(base({ spec: undefined }), []);
    expect(none.edgeCases).toEqual([]);
    expect(none.risk).toBeNull();
  });

  it("calls a verified QA run with no exit code stopped, and a failed run found problems", () => {
    const qa = { passed: false, command: "npm test", exitCode: null, output: "", verified: true, testsAdded: [], notes: "  ", failures: [], at: 1 };
    const r = mergeCase(base({ qa, checks: [{ gate: "qa", status: "failed" }] }), []).qa;
    expect(r.status).toBe("Failed");
    expect(r.result).toMatchObject({ verdict: "Found problems", exitCode: "None (the run was stopped)", verified: true, notes: "" });
  });

  it("treats a verified flag without a command as not verified", () => {
    const qa = { passed: true, command: null, exitCode: 0, output: "", verified: true, testsAdded: [], notes: "", failures: [], at: 1 };
    const r = mergeCase(base({ qa }), []).qa.result!;
    expect(r.verified).toBe(false);
    expect(r.exitCode).toBe("0");
  });

  it("lists every auditor in order and explains each missing one", () => {
    const audits = mergeCase(base({ checks: [{ gate: "qa", status: "passed" }, { gate: "review", status: "passed" }] }), []).audits;
    expect(audits.map((a) => a.gate)).toEqual(["security", "accessibility", "performance", "review"]);
    expect(audits.find((a) => a.gate === "performance")!.message).toBe("Not needed for this change: nothing found that could slow things down.");
    for (const a of audits) expect(a.message ?? a.verdict).toBeTruthy();
  });

  it("does not show a verdict for a skipped check even if a stale review exists", () => {
    const review: CodeReview = { approved: true, summary: "old", findings: [], doneWell: [], commit: "a", changesAsked: 0, at: 1 };
    const a = mergeCase(base({ checks: [{ gate: "review", status: "skipped", note: "No reviewer hired" }], reviews: { review } }), []).audits.find((x) => x.gate === "review")!;
    expect(a.verdict).toBeNull();
    expect(a.message).toBe("No reviewer hired.");
  });

  it("omits roles with no spend and keeps a $0 role as $0.00 when cost is known", () => {
    const c = mergeCase(base({ costUsd: 0, turns: 1, costByRole: { worker: 0 } }), []).cost;
    expect(c.total).toBe("$0.00 over 1 turn");
    expect(c.roles).toEqual([{ label: "Builder", amount: "$0.00" }]);
  });

  it("ignores dismissed and unanswered question cards and other tasks' cards", () => {
    const items = [
      item({ answer: null }),
      item({ dismissed: true }),
      item({ escalation: { taskId: "other", gate: "review" } }),
    ];
    expect(settledChecks(items, "task_1")).toEqual({});
    expect(mergeCase(base(), items).audits.every((a) => a.yourPart.length === 0)).toBe(true);
  });

  it("uses the latest answer for a check", () => {
    expect(settledChecks([item({ answer: "first" }), item({ answer: "second" })], "task_1")).toEqual({ review: "second" });
  });

  it("counts findings by severity with plural nits", () => {
    const f = (severity: "critical" | "required" | "optional" | "nit") => ({ severity, axis: "readability" as const, file: "a", line: 1, issue: "i" });
    expect(severityCounts({ findings: [] })).toBe("none");
    expect(severityCounts({ findings: [f("nit"), f("nit"), f("required")] })).toBe("1 required, 2 nits");
  });
});
