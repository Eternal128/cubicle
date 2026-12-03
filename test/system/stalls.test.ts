// An agent that stops calling tools on its task gets one nudge from Cubicle,
// then one action item. The clock is injected and check() is called by hand,
// so nothing here waits on real time.
import { describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { StallWatch } from "../../src/server/core/stalls.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { AgentEvent, AgentRuntime } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { configSchema } from "../../src/shared/schemas.js";

const MINUTE = 60_000;

function office() {
  const store = Store.load(initialState("repo", 1, true), null);
  const clock = { now: 0 };
  /** What the next turn does. */
  const script: { events: AgentEvent[] } = { events: [] };
  const runtime: AgentRuntime = {
    name: "quiet",
    async *runTurn() {
      yield* script.events;
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  const workspace = new MemoryWorkspace();
  let watch: StallWatch | null = null;
  const orchestrator = new Orchestrator(store, runtime, workspace, {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    onToolCall: (id) => watch?.toolCall(id),
  });
  const tools = new ToolHost(store, workspace, (...args) => orchestrator.notify(...args));
  watch = new StallWatch(store, {
    minutes: () => 10,
    now: () => clock.now,
    nudge: (id) => tools.nudge(id, "Cubicle"),
  });
  const worker = store.workers()[0]!;
  const give = (title: string) => {
    const task = store.addTask(title, "Details.");
    store.updateTask(task.id, { status: "assigned", assigneeId: worker.id });
    store.updateTask(task.id, { status: "in_progress" });
    store.updateAgent(worker.id, { taskId: task.id });
    return task;
  };
  const task = give("Add a dark mode toggle");
  orchestrator.start();

  /** Moves the clock on, checks, and lets any turn that started finish. */
  const pass = async (minutes: number) => {
    clock.now += minutes * MINUTE;
    watch.check();
    await orchestrator.whenIdle();
  };
  const turn = async (...events: AgentEvent[]) => {
    script.events = events;
    orchestrator.notify(worker.id, "human", "Carry on");
    await orchestrator.whenIdle();
    script.events = [];
  };
  const nudges = () => store.snapshot().messages.filter((m) => m.from === "Cubicle" && m.to === worker.id);
  const cards = () => store.snapshot().actionItems;
  return { store, orchestrator, tools, watch, clock, worker, task, give, pass, turn, nudges, cards };
}

const TOOL: AgentEvent = { type: "tool", name: "Bash", summary: "Running tests" };

describe("stalled agents", () => {
  it("get exactly one nudge from Cubicle after N minutes without a tool call", async () => {
    const o = office();
    await o.pass(0);
    const turns = o.store.agent(o.worker.id)!.turns; // start() already sent a "carry on" note
    await o.pass(9);
    expect(o.nudges()).toHaveLength(0);
    await o.pass(1);
    await o.pass(1);
    expect(o.nudges()).toHaveLength(1);
    expect(o.nudges()[0]!.text).toContain("carry on with your task");
    expect(o.store.agent(o.worker.id)!.turns).toBe(turns + 1); // the nudge reached them
    expect(o.cards()).toHaveLength(0);
  });

  it("raise exactly one action item after another N minutes, and are not nudged again", async () => {
    const o = office();
    await o.pass(0);
    await o.pass(10);
    await o.pass(9);
    expect(o.cards()).toHaveLength(0);
    await o.pass(1);
    await o.pass(60);
    expect(o.cards()).toHaveLength(1);
    expect(o.cards()[0]).toMatchObject({ agentId: o.worker.id, answer: null });
    expect(o.cards()[0]!.question).toContain("Add a dark mode toggle");
    expect(o.nudges()).toHaveLength(1);

    // Dismissing the card does not start the cycle over.
    o.tools.dismiss(o.cards()[0]!.id);
    await o.orchestrator.whenIdle();
    await o.pass(60);
    expect(o.cards()).toHaveLength(1);
    expect(o.nudges()).toHaveLength(1);
  });

  it("take back the card when the agent gets going again by itself", async () => {
    const o = office();
    await o.pass(0);
    await o.pass(10);
    await o.pass(10);
    expect(o.cards().filter((c) => c.answer === null)).toHaveLength(1);
    await o.turn(TOOL);
    expect(o.cards()[0]).toMatchObject({ dismissed: true });
    expect(o.store.agent(o.worker.id)!.status).not.toBe("waiting");
  });

  it("leave the Nudge button's message coming from the human", async () => {
    const o = office();
    o.tools.nudge(o.worker.id);
    await o.orchestrator.whenIdle();
    expect(o.store.snapshot().messages.at(-1)).toMatchObject({ from: "human", to: o.worker.id });
    expect(o.nudges()).toHaveLength(0);
  });

  it("are not saved by text or thinking", async () => {
    const o = office();
    await o.pass(0);
    await o.pass(9);
    await o.turn({ type: "thinking" }, { type: "text", text: "Still on it" });
    await o.pass(1);
    expect(o.nudges()).toHaveLength(1);
  });

  it("start the count again at each tool call, including the one that clears a nudge", async () => {
    const o = office();
    await o.pass(0);
    await o.pass(9);
    await o.turn(TOOL);
    await o.pass(9);
    expect(o.nudges()).toHaveLength(0);
    await o.pass(1);
    expect(o.nudges()).toHaveLength(1);

    await o.turn(TOOL);
    await o.pass(10);
    expect(o.cards()).toHaveLength(0);
    expect(o.nudges()).toHaveLength(2);
  });

  it("are timed from when a long tool call began", async () => {
    const o = office();
    await o.turn(TOOL); // the only event a call makes, however long it runs
    await o.pass(9);
    expect(o.nudges()).toHaveLength(0);
    await o.pass(1);
    expect(o.nudges()).toHaveLength(1);
  });

  it("get a fresh count and a fresh nudge with a new task", async () => {
    const o = office();
    await o.pass(0);
    await o.pass(10);
    o.give("Add a shipping estimate");
    await o.pass(0);
    await o.pass(9);
    expect(o.nudges()).toHaveLength(1);
    expect(o.cards()).toHaveLength(0);
    await o.pass(1);
    expect(o.nudges()).toHaveLength(2);
  });

  it.each(["checks", "review"] as const)("are not counted while the task is in %s", async (status) => {
    const o = office();
    await o.pass(0);
    o.store.updateTask(o.task.id, { status });
    await o.pass(60);
    expect(o.nudges()).toHaveLength(0);

    // Sent back: a full N minutes again.
    o.store.updateTask(o.task.id, { status: "in_progress" });
    await o.pass(0);
    await o.pass(9);
    expect(o.nudges()).toHaveLength(0);
  });

  it("are left alone while paused, and get a full N minutes on resume", async () => {
    const o = office();
    await o.pass(0);
    o.orchestrator.pause(o.worker.id);
    await o.pass(60);
    o.orchestrator.resume(o.worker.id);
    await o.pass(0);
    await o.pass(9);
    expect(o.nudges()).toHaveLength(0);
  });

  it("are left alone while the office is stopped, and get a full N minutes on start", async () => {
    const o = office();
    await o.pass(0);
    o.orchestrator.stop();
    await o.pass(60);
    o.orchestrator.start();
    await o.orchestrator.whenIdle();
    const before = o.nudges().length; // start() sends its own "carry on" note
    await o.pass(0);
    await o.pass(9);
    expect(o.nudges()).toHaveLength(before);
  });

  it("are left alone while waiting on an open question", async () => {
    const o = office();
    await o.pass(0);
    o.store.addActionItem(o.worker.id, "Business days or calendar days?");
    await o.pass(60);
    expect(o.nudges()).toHaveLength(0);
    expect(o.cards()).toHaveLength(1);
  });

  it("are left alone while waiting out a rate limit", async () => {
    const o = office();
    await o.pass(0);
    o.store.updateAgent(o.worker.id, { rateLimitedUntil: 60 * MINUTE });
    await o.pass(30);
    expect(o.nudges()).toHaveLength(0);
    expect(o.cards()).toHaveLength(0);
  });

  it("are left alone while stopped at their budget, and watched again once it is raised", async () => {
    const o = office();
    await o.pass(0);
    o.store.updateAgent(o.worker.id, { costUsd: 5 });
    o.orchestrator.notify(o.worker.id, "human", "Carry on"); // stops them: out of budget
    o.tools.dismiss(o.cards()[0]!.id);
    // A stop and start clears the desk's status, not the fact that they're stopped.
    o.orchestrator.stop();
    o.orchestrator.start();
    // Their mail waits for budget, so the office never goes idle: check by hand.
    o.watch.check();
    o.clock.now += 60 * MINUTE;
    o.watch.check();
    expect(o.nudges()).toHaveLength(0);

    o.orchestrator.setBudgets(1, 10);
    await o.orchestrator.whenIdle();
    await o.pass(0);
    await o.pass(10);
    expect(o.nudges()).toHaveLength(1);
  });

  it("are not nudged at once by a new watch (Cubicle restarted)", async () => {
    const o = office();
    let now = 1_000_000 * MINUTE;
    const nudged: string[] = [];
    const watch = new StallWatch(o.store, { minutes: () => 10, now: () => now, nudge: (id) => nudged.push(id) });
    watch.check();
    expect(nudged).toEqual([]);
    now += 10 * MINUTE;
    watch.check();
    expect(nudged).toEqual([o.worker.id]);
  });
});

describe("nudgeAfterMinutes", () => {
  it("defaults to 10 and can be set", () => {
    expect(configSchema.parse({}).nudgeAfterMinutes).toBe(10);
    expect(configSchema.parse({ nudgeAfterMinutes: 25 }).nudgeAfterMinutes).toBe(25);
    expect(configSchema.safeParse({ nudgeAfterMinutes: 0 }).success).toBe(false);
  });
});
