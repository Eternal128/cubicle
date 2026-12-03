// QA's checks of the stall watch: boundaries, tasks past work, config limits.
// The clock is injected and check() is called by hand.
import { describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { StallWatch } from "../../src/server/core/stalls.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { AgentRuntime } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { configSchema } from "../../src/shared/schemas.js";

const MINUTE = 60_000;

function office(minutes = 10) {
  const store = Store.load(initialState("repo", 1, true), null);
  const clock = { now: 0 };
  const runtime: AgentRuntime = {
    name: "quiet",
    async *runTurn() {
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  const workspace = new MemoryWorkspace();
  const orchestrator = new Orchestrator(store, runtime, workspace, {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
  });
  const tools = new ToolHost(store, workspace, (...args) => orchestrator.notify(...args));
  const watch = new StallWatch(store, {
    minutes: () => minutes,
    now: () => clock.now,
    nudge: (id) => tools.nudge(id, "Cubicle"),
  });
  const worker = store.workers()[0]!;
  const task = store.addTask("Add a dark mode toggle", "Details.");
  store.updateTask(task.id, { status: "assigned", assigneeId: worker.id });
  store.updateTask(task.id, { status: "in_progress" });
  store.updateAgent(worker.id, { taskId: task.id });
  orchestrator.start();
  const at = async (ms: number) => {
    clock.now = ms;
    watch.check();
    await orchestrator.whenIdle();
  };
  const nudges = () => store.snapshot().messages.filter((m) => m.from === "Cubicle" && m.to === worker.id);
  const cards = () => store.snapshot().actionItems;
  return { store, tools, watch, clock, worker, task, at, nudges, cards };
}

describe("stalled agents (QA)", () => {
  it("does not nudge one millisecond before N minutes, and nudges at N", async () => {
    const o = office();
    await o.at(0);
    await o.at(10 * MINUTE - 1);
    expect(o.nudges()).toHaveLength(0);
    await o.at(10 * MINUTE);
    expect(o.nudges()).toHaveLength(1);
  });

  it("raises no action item one millisecond before the second N minutes, then exactly one", async () => {
    const o = office();
    await o.at(0);
    await o.at(10 * MINUTE);
    await o.at(20 * MINUTE - 1);
    expect(o.cards()).toHaveLength(0);
    await o.at(20 * MINUTE);
    expect(o.cards()).toHaveLength(1);
    await o.at(60 * MINUTE);
    await o.at(120 * MINUTE);
    expect(o.cards()).toHaveLength(1);
    expect(o.nudges()).toHaveLength(1);
  });

  it("uses a custom N", async () => {
    const o = office(3);
    await o.at(0);
    await o.at(3 * MINUTE - 1);
    expect(o.nudges()).toHaveLength(0);
    await o.at(3 * MINUTE);
    expect(o.nudges()).toHaveLength(1);
  });

  it("does not count a task in checks", async () => {
    const o = office();
    await o.at(0);
    o.store.updateTask(o.task.id, { status: "checks" });
    await o.at(10 * MINUTE);
    await o.at(30 * MINUTE);
    expect(o.nudges()).toHaveLength(0);
    expect(o.cards()).toHaveLength(0);
  });

  it("does not count a task in review", async () => {
    const o = office();
    await o.at(0);
    o.store.updateTask(o.task.id, { status: "review" });
    await o.at(10 * MINUTE);
    await o.at(30 * MINUTE);
    expect(o.nudges()).toHaveLength(0);
    expect(o.cards()).toHaveLength(0);
  });

  it("does not nudge an agent with no task", async () => {
    const o = office();
    o.store.updateAgent(o.worker.id, { taskId: null });
    await o.at(0);
    await o.at(30 * MINUTE);
    expect(o.nudges()).toHaveLength(0);
    expect(o.cards()).toHaveLength(0);
  });

  it("a tool call after the nudge restarts the round: nudged again only after N more", async () => {
    const o = office();
    await o.at(0);
    await o.at(10 * MINUTE);
    o.clock.now = 15 * MINUTE;
    o.watch.toolCall(o.worker.id);
    await o.at(24 * MINUTE);
    expect(o.nudges()).toHaveLength(1);
    expect(o.cards()).toHaveLength(0);
    await o.at(25 * MINUTE);
    expect(o.nudges()).toHaveLength(2);
  });

  it("a new task after the action item gets its own nudge and card", async () => {
    const o = office();
    await o.at(0);
    await o.at(10 * MINUTE);
    await o.at(20 * MINUTE);
    expect(o.cards()).toHaveLength(1);
    for (const c of o.cards()) await o.tools.dismiss(c.id);
    const next = o.store.addTask("Add a footer", "Details.");
    o.store.updateTask(o.task.id, { status: "done" });
    o.store.updateTask(next.id, { status: "assigned", assigneeId: o.worker.id });
    o.store.updateTask(next.id, { status: "in_progress" });
    o.store.updateAgent(o.worker.id, { taskId: next.id });
    await o.at(21 * MINUTE);
    await o.at(31 * MINUTE);
    expect(o.nudges()).toHaveLength(2);
  });

  it("the action item names the agent and task in plain words", async () => {
    const o = office();
    await o.at(0);
    await o.at(10 * MINUTE);
    await o.at(20 * MINUTE);
    const text = JSON.stringify(o.cards()[0]);
    expect(text).toContain("Add a dark mode toggle");
    expect(text).toContain(o.worker.name);
  });
});

describe("nudgeAfterMinutes limits", () => {
  const base = { workers: 1 };
  it("rejects zero and negative", () => {
    expect(configSchema.safeParse({ ...base, nudgeAfterMinutes: 0 }).success).toBe(false);
    expect(configSchema.safeParse({ ...base, nudgeAfterMinutes: -5 }).success).toBe(false);
  });
  it("rejects a non-number", () => {
    expect(configSchema.safeParse({ ...base, nudgeAfterMinutes: "ten" }).success).toBe(false);
  });
});

describe("the manual Nudge", () => {
  it("still comes from the human by default", () => {
    const o = office();
    o.tools.nudge(o.worker.id);
    const msgs = o.store.snapshot().messages.filter((m) => m.to === o.worker.id);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.from).toBe("human");
  });
});
