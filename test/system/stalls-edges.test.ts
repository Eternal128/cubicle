// Edge cases of the stall watch that stalls.test.ts doesn't reach. The clock is
// injected and check() is called by hand.
import { describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { StallWatch } from "../../src/server/core/stalls.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { AgentRuntime } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

const MINUTE = 60_000;

function office() {
  const store = Store.load(initialState("repo", 2, true), null);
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
  const tools = new ToolHost(store, workspace, (...args) => orchestrator.notify(...args), {
    sandbox: () => ({ enabled: true, allowedDomains: [] }),
  });
  const watch = new StallWatch(store, {
    minutes: () => 10,
    now: () => clock.now,
    nudge: (id) => tools.nudge(id, "Cubicle"),
  });
  const [first, second] = store.workers();
  for (const [worker, title] of [[first!, "Add a dark mode toggle"], [second!, "Add a shipping estimate"]] as const) {
    const task = store.addTask(title, "Details.");
    store.updateTask(task.id, { status: "assigned", assigneeId: worker.id });
    store.updateTask(task.id, { status: "in_progress" });
    store.updateAgent(worker.id, { taskId: task.id });
  }
  orchestrator.start();
  const pass = async (minutes: number) => {
    clock.now += minutes * MINUTE;
    watch.check();
    await orchestrator.whenIdle();
  };
  const nudgesTo = (id: string) => store.snapshot().messages.filter((m) => m.from === "Cubicle" && m.to === id);
  return { store, orchestrator, tools, watch, clock, first: first!, second: second!, pass, nudgesTo };
}

describe("stalled agents: edge cases", () => {
  it("does not nudge a second agent waiting on the same open website question", async () => {
    const o = office();
    await o.pass(0);
    const why = { domain: "api.stripe.com", why: "The tests call it." };
    o.tools.requestWebsite(o.first.id, why);
    o.tools.requestWebsite(o.second.id, why); // joins the first one's card
    await o.pass(10);
    expect(o.nudgesTo(o.first.id)).toHaveLength(0);
    expect(o.nudgesTo(o.second.id)).toHaveLength(0);
  });

  it("does not nudge an agent stopped at its budget after its card is dismissed", async () => {
    const o = office();
    await o.pass(0);
    o.store.updateAgent(o.first.id, { costUsd: 5 });
    o.orchestrator.notify(o.first.id, "human", "Carry on"); // stops them: out of budget
    const card = o.store.snapshot().actionItems.find((i) => i.agentId === o.first.id)!;
    o.tools.dismiss(card.id);
    // Their mail now waits for budget, so the office never goes idle: check by hand.
    o.watch.check();
    o.clock.now += 10 * MINUTE;
    o.watch.check();
    expect(o.nudgesTo(o.first.id)).toHaveLength(0);
  });

  it("nudges each quiet agent once, independently", async () => {
    const o = office();
    await o.pass(0);
    await o.pass(10);
    await o.pass(1);
    expect(o.nudgesTo(o.first.id)).toHaveLength(1);
    expect(o.nudgesTo(o.second.id)).toHaveLength(1);
  });
});
