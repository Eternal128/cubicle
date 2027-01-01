// Mail sent while a stopped turn is still shutting down. A runtime accepts live
// messages until its process is gone, so the scripted one (which refuses
// Cubicle's notices) can't show this: these tests bring their own.
import { describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { AgentRuntime } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Ada's first turn runs until `exit()`, and takes live messages all that time. */
function office() {
  const store = Store.load(initialState("repo", 1, true), null);
  const prompts: string[] = [];
  const delivered: string[] = [];
  let exit = () => {};
  const gone = new Promise<void>((resolve) => (exit = resolve));
  const runtime: AgentRuntime = {
    name: "slow to stop",
    async *runTurn(request) {
      prompts.push(request.prompt);
      if (prompts.length === 1) await gone;
      yield { type: "done", costUsd: 0, summary: null };
    },
    deliver: (_agentId, _id, text) => {
      delivered.push(text);
      return true;
    },
  };
  const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), { turnBudgetUsd: 1, agentBudgetUsd: 5, mcpUrl: () => "", mcpToken: () => "" });
  const task = store.addTask("Add dark mode", "Details.");
  store.updateTask(task.id, { status: "assigned", assigneeId: "ada" });
  store.updateAgent("ada", { taskId: task.id });
  orchestrator.start();
  return { store, orchestrator, prompts, delivered, exit, task };
}

describe("mail for an agent whose turn was just stopped", () => {
  it("the restart notice starts the next turn instead of going into the stopped one", async () => {
    const o = office();
    await settle();
    expect(o.prompts).toHaveLength(1);
    o.orchestrator.restart("ada");
    expect(o.delivered).toEqual([]);
    o.exit();
    await o.orchestrator.whenIdle();
    expect(o.prompts).toHaveLength(2);
    expect(o.prompts[1]).toContain(`You were restarted with a fresh session. Your task is ${o.task.id}`);
  });

  it("a message sent right after pause and resume waits for the next turn", async () => {
    const o = office();
    await settle();
    o.orchestrator.pause("ada");
    o.orchestrator.resume("ada");
    o.orchestrator.notify("ada", "human", "Use purple.");
    expect(o.delivered).toEqual([]);
    o.exit();
    await o.orchestrator.whenIdle();
    expect(o.prompts[1]).toContain("Use purple.");
  });

  it("a running turn still gets messages live", async () => {
    const o = office();
    await settle();
    o.orchestrator.notify("ada", "human", "Use purple.");
    expect(o.delivered).toHaveLength(1);
    o.exit();
    await o.orchestrator.whenIdle();
  });
});
