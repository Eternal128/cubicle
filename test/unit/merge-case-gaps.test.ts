// More edges for the "Why merge?" case: not-met criteria, cost with nothing priced, no cost yet.
import { describe, expect, it } from "vitest";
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
  spec: { goal: "G", acceptance: ["One"], edgeCases: [], risk: "high", riskReasons: [], files: [], rules: [] },
  ...over,
});

describe("merge case gaps", () => {
  it("shows a criterion the builder says is not met, with its evidence", () => {
    const t = base({ build: { summary: "", tested: { commands: [] }, criteria: [{ criterion: 1, met: false, evidence: "Ran out of time" }] } });
    expect(mergeCase(t, []).criteria[0]).toMatchObject({ state: "unmet", verdict: "Not met", evidence: "Ran out of time" });
  });

  it("says unknown, not $0, when the cost is unknown and no role has a price", () => {
    const c = mergeCase(base({ costUnknown: true, costUsd: 0, turns: 2 }), []).cost;
    expect(c.total).toBe("Unknown, over 2 turns");
    expect(c.total).not.toContain("$0");
    expect(c.note).not.toBeNull();
  });

  it("says no turns counted when there is no cost at all", () => {
    const c = mergeCase(base(), []).cost;
    expect(c.total).toBe("No turns counted toward this task yet");
    expect(c.roles).toEqual([]);
  });

  it("marks a high-risk spec as high risk", () => {
    expect(mergeCase(base(), []).risk).toMatch(/^High risk/);
  });
});
