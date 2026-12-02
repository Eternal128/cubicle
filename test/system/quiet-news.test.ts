// News that needs no action (a builder freed up with nothing left to hand
// out, a task's checks passed while others are still being built) doesn't
// start a lead turn: it waits in the lead's inbox and rides along with the
// next real one. Every lead turn re-reads the lead's whole session, so this
// is what keeps a small team cheap.
import { describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { AgentRuntime, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

/** A runtime that records each turn's prompt and does nothing else. */
function recorder() {
  const turns: { agentId: string; prompt: string }[] = [];
  const runtime: AgentRuntime = {
    name: "recorder",
    async *runTurn(request: TurnRequest) {
      turns.push({ agentId: request.agent.id, prompt: request.prompt });
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  return { runtime, turns };
}

describe("quiet news", () => {
  it("waits for the lead's next turn instead of starting one", async () => {
    const store = Store.load(initialState("repo", 1, true), null);
    const { runtime, turns } = recorder();
    const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), { turnBudgetUsd: 1, agentBudgetUsd: 5, mcpUrl: () => "", mcpToken: () => "" });
    orchestrator.start();

    orchestrator.notify("lead", "Ada", "I opened a PR for task_1. I'm free for the next task.", undefined, { wake: false });
    await orchestrator.whenIdle(); // quiet news doesn't keep the team busy
    expect(turns).toEqual([]);
    expect(orchestrator.pendingMail("lead")).toBe(1);

    orchestrator.notify("lead", "human", "Add a dark mode toggle");
    await orchestrator.whenIdle();
    expect(turns).toHaveLength(1);
    expect(turns[0]!.prompt).toContain("I opened a PR for task_1");
    expect(turns[0]!.prompt).toContain("Add a dark mode toggle");
    expect(orchestrator.pendingMail("lead")).toBe(0);
  });
});
