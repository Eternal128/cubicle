// QA's extra checks on the "Why merge?" shaping: wording shared with the evidence comment, and odd inputs.
import { describe, expect, it } from "vitest";
import { NOT_NEEDED, severityCounts } from "../../src/shared/evidence-words.js";
import type { Task } from "../../src/shared/types.js";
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
  spec: { goal: "G", acceptance: ["One", "Two"], edgeCases: [], risk: "low", riskReasons: [], files: [], rules: [] },
  ...over,
});

describe("merge case: QA's extra checks", () => {
  it("treats whitespace-only evidence as no evidence", () => {
    const t = base({ build: { summary: "", tested: { commands: [] }, criteria: [{ criterion: 1, met: true, evidence: "   \n " }] } });
    expect(mergeCase(t, []).criteria[0].evidence).toBe("The builder gave no evidence.");
  });

  it("keeps a met and an unanswered criterion apart in order", () => {
    const t = base({ build: { summary: "", tested: { commands: [] }, criteria: [{ criterion: 1, met: true, evidence: "e" }] } });
    expect(mergeCase(t, []).criteria.map((c) => c.state)).toEqual(["met", "unanswered"]);
  });

  it("gives an empty criteria list for a spec with no acceptance lines", () => {
    const t = base({ spec: { goal: "G", acceptance: [], edgeCases: [], risk: "low", riskReasons: [], files: [], rules: [] } });
    expect(mergeCase(t, []).criteria).toEqual([]);
  });

  it("uses the shared not-needed wording for an auditor off the route", () => {
    const t = base({
      checks: [
        { gate: "qa", status: "passed" },
        { gate: "review", status: "passed" },
      ] as Task["checks"],
    });
    const security = mergeCase(t, []).audits.find((a) => a.gate === "security");
    expect(security?.message).toBe(`Not needed for this change: ${NOT_NEEDED.security}.`);
    expect(security?.verdict).toBeNull();
  });

  it("says 'none' for a review with no findings", () => {
    expect(severityCounts({ findings: [] })).toBe("none");
  });

  it("puts unknown cost with a priced role as 'At least', not an exact total", () => {
    const c = mergeCase(base({ costUnknown: true, costUsd: 1.5, costByRole: { worker: 1.5 }, turns: 1 }), []).cost;
    expect(c.total).toMatch(/^At least /);
    expect(c.total).toContain("over 1 turn");
    expect(c.total).not.toContain("turns");
  });
});
