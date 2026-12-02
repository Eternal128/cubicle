// A resumed Claude Code session reports its running total, not each turn's
// cost. A task is charged what each turn added, the same as its builder, so
// the costs on tasks still add up to what the team spent.
import { expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { AgentRuntime } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

it("charges a task each turn's cost, not the session's running total", async () => {
  const store = Store.load(initialState("repo", 1, true), null);
  let total = 0;
  const runtime: AgentRuntime = {
    name: "resumed",
    async *runTurn() {
      total = Math.round((total + 0.01) * 100) / 100;
      yield { type: "session", sessionId: "s1" };
      yield { type: "done", costUsd: total, sessionTotal: true, summary: null };
    },
  };
  const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), { turnBudgetUsd: 1, agentBudgetUsd: 5, mcpUrl: () => "", mcpToken: () => "" });
  const worker = store.workers()[0]!;
  const task = store.addTask("Add a dark mode toggle", "Header switch.");
  store.updateAgent(worker.id, { taskId: task.id });
  orchestrator.start();

  for (const step of ["Start", "Carry on", "Finish"]) {
    orchestrator.notify(worker.id, "human", step);
    await orchestrator.whenIdle();
  }
  // The session reported 0.01, 0.02 and 0.03: three turns of $0.01, not $0.06.
  expect(store.agent(worker.id)?.costUsd).toBe(0.03);
  expect(store.task(task.id)?.costUsd).toBe(0.03);
});
