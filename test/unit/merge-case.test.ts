// What the "Why merge?" panel says about a task, including every missing piece.
import { describe, expect, it } from "vitest";
import type { ActionItem, CodeReview, Task } from "../../src/shared/types.js";
import { mergeCase } from "../../src/web/data/merge-case.js";

const review = (over: Partial<CodeReview> = {}): CodeReview => ({
  approved: true,
  summary: "Reads well.",
  findings: [],
  doneWell: ["Small"],
  commit: "a".repeat(40),
  changesAsked: 0,
  at: 1,
  ...over,
});

const task = (over: Partial<Task> = {}): Task => ({
  id: "task_1",
  title: "Add dark mode",
  description: "",
  status: "review",
  assigneeId: "ada",
  branch: "feat/dark",
  prUrl: "https://github.com/a/b/pull/4",
  note: null,
  createdAt: 1,
  updatedAt: 1,
  spec: { goal: "Dark mode", acceptance: ["A switch", "It is remembered"], edgeCases: [], risk: "low", riskReasons: [], files: [], rules: [] },
  build: { summary: "", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "theme.test.ts" }] },
  checks: [
    { gate: "qa", status: "passed" },
    { gate: "review", status: "passed" },
  ],
  qa: { passed: true, command: "npm test", exitCode: 0, output: "", verified: true, testsAdded: ["a.test.ts"], notes: "", failures: [], at: 1 },
  reviews: { review: review({ findings: [{ severity: "nit", axis: "readability", file: "a.ts", line: 3, issue: "Rename" }] }) },
  costUsd: 0.75,
  turns: 3,
  costByRole: { worker: 0.5, qa: 0.25 },
  ...over,
});

const gate = (t: Task, name: string, items: ActionItem[] = []) => mergeCase(t, items).audits.find((a) => a.gate === name)!;

describe("the case for merging", () => {
  it("answers each criterion, and says when the builder didn't", () => {
    const c = mergeCase(task(), []);
    expect(c.goal).toBe("Dark mode");
    expect(c.criteria).toEqual([
      { number: 1, text: "A switch", state: "met", verdict: "Met", evidence: "theme.test.ts" },
      { number: 2, text: "It is remembered", state: "unanswered", verdict: "Not answered", evidence: "The builder didn't answer this one." },
    ]);
    const unmet = task({ build: { summary: "", tested: { commands: [] }, criteria: [{ criterion: 1, met: false, evidence: "No switch" }] } });
    expect(mergeCase(unmet, []).criteria[0]).toMatchObject({ state: "unmet", verdict: "Not met", evidence: "No switch" });
  });

  it("says a task has no spec", () => {
    const c = mergeCase(task({ spec: undefined }), []);
    expect(c.goal).toBeNull();
    expect(c.criteria).toEqual([]);
    expect(c.noSpec).toBe("This task has no spec, so there was no plan to check it against.");
  });

  it("shows what Cubicle ran for QA", () => {
    expect(mergeCase(task(), []).qa).toMatchObject({ status: "Passed", message: null, result: { verdict: "Passed", command: "npm test", exitCode: "0", verified: true } });
  });

  it("says when QA hasn't run, was skipped, or wasn't verified", () => {
    expect(mergeCase(task({ qa: undefined, checks: [{ gate: "qa", status: "pending" }] }), []).qa).toMatchObject({ message: "QA hasn't run yet.", result: null });
    expect(mergeCase(task({ qa: undefined, checks: [{ gate: "qa", status: "skipped" }] }), []).qa.message).toBe("Nobody is hired for QA.");
    expect(mergeCase(task({ qa: undefined, checks: undefined }), []).qa.message).toBe("QA hasn't run yet.");
    const word = task({ qa: { ...task().qa!, verified: false, command: null, exitCode: null, passed: false, failures: [{ test: "weekend", reason: "Counts Sunday" }] } });
    expect(mergeCase(word, []).qa.result).toMatchObject({
      verified: false,
      verification: "Not verified by Cubicle: it had no test result of its own, so this rests on QA's word.",
      command: "None",
      exitCode: "None",
      failures: [{ test: "weekend", reason: "Counts Sunday" }],
    });
  });

  it("gives each auditor's verdict and counts, or why there is none", () => {
    expect(gate(task(), "review")).toMatchObject({ status: "Passed", verdict: "Approved", counts: "1 nit", summary: "Reads well." });
    expect(gate(task(), "security").message).toBe("Not needed for this change: low risk.");
    expect(gate(task(), "accessibility").message).toBe("Not needed for this change: no UI changes found.");
    expect(gate(task({ reviews: undefined }), "review").message).toBe("No verdict recorded.");
    expect(gate(task({ reviews: undefined, checks: [{ gate: "review", status: "pending" }] }), "review").message).toBe("Review hasn't run yet.");
    expect(gate(task({ reviews: undefined, checks: [{ gate: "review", status: "skipped" }] }), "review").message).toBe("Nobody is hired for review.");
    expect(gate(task({ reviews: undefined, checks: undefined }), "security").message).toBe("No checks ran on this task.");
  });

  it("says how you settled a check from a question card", () => {
    const t = task({ reviews: { review: review({ approved: false, human: { note: "Fix the name" } }) } });
    const item: ActionItem = { id: "i", agentId: "edsger", question: "?", answer: "Ship as is", at: 1, escalation: { taskId: "task_1", gate: "review" } };
    expect(gate(t, "review", [item])).toMatchObject({
      verdict: "Changes requested",
      yourPart: ['You answered a question card about this check: "Ship as is".', 'You sent it back to the builder from a question card: "Fix the name"'],
    });
  });

  it("splits the cost by role", () => {
    expect(mergeCase(task(), []).cost).toEqual({
      total: "$0.75 over 3 turns",
      roles: [
        { label: "Builder", amount: "$0.50" },
        { label: "QA", amount: "$0.25" },
      ],
      note: null,
    });
  });

  it("keeps unknown cost unknown, never $0", () => {
    const none = mergeCase(task({ costUsd: 0, costByRole: undefined, costUnknown: true }), []).cost;
    expect(none.total).toBe("Unknown, over 3 turns");
    expect(JSON.stringify(none)).not.toContain("$0.00");
    expect(mergeCase(task({ costUnknown: true }), []).cost.total).toBe("At least $0.75 over 3 turns");
    expect(mergeCase(task({ costUsd: undefined }), []).cost.total).toBe("No turns counted toward this task yet");
  });
});
