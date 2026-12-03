import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import type { Task } from "../../src/shared/types.js";
import { costSummary, splitByRole, took } from "../../src/web/data/costs.js";
import { usd } from "../../src/web/ui/time.js";

const task = (id: string, status: Task["status"], extra: Partial<Task>): Task => ({
  id,
  title: `Task ${id}`,
  description: "",
  status,
  assigneeId: "ada",
  branch: null,
  prUrl: null,
  note: null,
  createdAt: 0,
  updatedAt: 0,
  ...extra,
});

describe("what the work cost", () => {
  const state = initialState("shop", 2, false);
  state.agents = state.agents.map((a) => ({ ...a, costUsd: a.id === "lead" ? 0.3 : a.id === "ada" ? 1.2 : 0.5, turns: 3 }));
  state.tasks = [
    task("t1", "done", { costUsd: 0.9, turns: 4, startedAt: 1_000, doneAt: 61_000 }),
    task("t2", "done", { costUsd: 0.5, turns: 2, startedAt: 0, doneAt: 3_600_000, assigneeId: "linus" }),
    task("t3", "in_progress", { costUsd: 0.25, turns: 1, startedAt: 100_000 }),
    task("t4", "spec_ready", { assigneeId: null }),
  ];

  it("totals by task, most expensive first, with turns and time taken", () => {
    const c = costSummary(state, 160_000);
    expect(c.tasks.map((t) => [t.id, t.costUsd, t.turns, t.tookMs, t.who])).toEqual([
      ["t1", 0.9, 4, 60_000, "Ada"],
      ["t2", 0.5, 2, 3_600_000, "Linus"],
      ["t3", 0.25, 1, 60_000, "Ada"], // still going: counted to now
      ["t4", 0, 0, null, null], // never started
    ]);
  });

  it("gives the average per merged PR, and what went to planning", () => {
    const c = costSummary(state, 160_000);
    expect(c.totalUsd).toBe(2);
    expect(c.merged).toBe(2);
    expect(c.perMergedUsd).toBe(0.7);
    expect(c.otherUsd).toBe(0.35); // 2.00 total − 1.65 on tasks
    expect(costSummary({ ...state, tasks: [] }, 0).perMergedUsd).toBeNull();
  });

  it("writes times the way people say them", () => {
    expect(took(45_000)).toBe("45 s");
    expect(took(12 * 60_000)).toBe("12 min");
    expect(took(125 * 60_000)).toBe("2 h 5 min");
    expect(took(120 * 60_000)).toBe("2 h");
  });

  it("keeps a removed worker's task spend in the total, so planning isn't understated", () => {
    const linus = state.tasks.find((t) => t.assigneeId === "linus")!;
    const without = { ...state, agents: state.agents.filter((a) => a.id !== "linus") }; // removed in Settings
    const c = costSummary(without, 160_000);
    expect(c.totalUsd).toBe(2); // 0.3 + 1.2 on the team, plus Linus's 0.5 still on his task
    expect(c.otherUsd).toBe(0.35);
    expect(c.tasks.find((t) => t.id === linus.id)!.who).toBe("linus");
  });

  it("says when part of the spend has no price, rather than showing it as free", () => {
    expect(costSummary(state, 160_000).unknown).toBe(false);
    const codex = { ...state, tasks: state.tasks.map((t) => (t.id === "t1" ? { ...t, costUnknown: true as const } : t)) };
    const c = costSummary(codex, 160_000);
    expect(c.unknown).toBe(true);
    expect(c.perMergedUnknown).toBe(true);
    expect(c.tasks.find((t) => t.id === "t1")!.unknown).toBe(true);
  });

  it("splits a task's cost by who spent it, biggest first", () => {
    expect(splitByRole({ qa: 0.1, worker: 0.42, reviewer: 0.05, security: 0 }, usd)).toBe("Builder $0.42 · QA tester $0.10 · Code reviewer $0.05");
    expect(splitByRole({}, usd)).toBe("");
  });
});
