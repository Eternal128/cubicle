// Cost per task when some turns have no price: Codex reports tokens, never dollars.
import { describe, expect, it } from "vitest";
import { checkEvidence } from "../../src/server/core/evidence.js";
import { recordedCost } from "../../src/server/core/report.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";

const fresh = () => {
  const store = new Store(initialState("acme", 1, true), null);
  return { store, id: store.addTask("Add a search API", "Search books by title").id };
};

describe("a task's cost when a turn has no price", () => {
  it("adds priced turns up by role", () => {
    const { store, id } = fresh();
    store.addTaskCost(id, "worker", 0.5);
    store.addTaskCost(id, "qa", 0.25);
    expect(store.task(id)).toMatchObject({ costUsd: 0.75, turns: 2, costByRole: { worker: 0.5, qa: 0.25 } });
    expect(store.task(id)?.costUnknown).toBeUndefined();
    expect(recordedCost(store.task(id)!)).toBe(0.75);
  });

  it("counts an unpriced turn as a turn, marks the cost unknown, and never says $0", () => {
    const { store, id } = fresh();
    store.addTaskCost(id, "worker", null);
    store.addTaskCost(id, "reviewer", null);
    const task = store.task(id)!;
    expect(task).toMatchObject({ turns: 2, costUnknown: true });
    expect(task.costByRole).toBeUndefined();
    expect(recordedCost(task)).toBeNull();
    const text = checkEvidence({ task });
    expect(text).toContain("### Cost\nUnknown, over 2 turns: this task ran on Codex, which reports tokens, not a price.");
    expect(text).not.toContain("$0.00");
  });

  it("gives the priced part as a floor when only some turns had a price", () => {
    const { store, id } = fresh();
    store.addTaskCost(id, "worker", 0.4);
    store.addTaskCost(id, "qa", null);
    const task = store.task(id)!;
    expect(task).toMatchObject({ costUsd: 0.4, turns: 2, costUnknown: true, costByRole: { worker: 0.4 } });
    expect(recordedCost(task)).toBeNull();
    expect(checkEvidence({ task })).toContain("At least $0.40: builder $0.40, over 2 turns. Some turns ran on Codex, which reports tokens, not a price, so the rest is unknown.");
  });
});
