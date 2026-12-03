// Context figure and sessions: a new task's fresh session, a restart, and incomplete usage mid-session.
import { describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { AgentEvent, AgentRuntime } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { contextLeft } from "../../src/web/ui/context.js";

function team(turns: AgentEvent[][]) {
  const store = Store.load(initialState("repo", 1, true), null);
  const runtime: AgentRuntime = {
    name: "context",
    async *runTurn() {
      yield* turns.shift() ?? [];
    },
  };
  const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), { turnBudgetUsd: 1, agentBudgetUsd: 5, mcpUrl: () => "", mcpToken: () => "" });
  const id = store.workers()[0]!.id;
  orchestrator.start();
  const turn = async () => {
    orchestrator.notify(id, "human", "Go");
    await orchestrator.whenIdle();
    return store.agent(id)?.context;
  };
  return { orchestrator, store, id, turn };
}

const session = (sessionId: string): AgentEvent => ({ type: "session", sessionId });
const used = (n: number | null): AgentEvent => ({ type: "context", used: n, model: "m" });
const size: AgentEvent = { type: "context_window", model: "m", window: 200_000 };

describe("context across sessions", () => {
  it("a restart clears the figure, and the next turn that reports nothing leaves it cleared", async () => {
    const { orchestrator, store, id, turn } = team([[session("s1"), used(50_000), size], []]);
    expect((await turn())?.used).toBe(50_000);
    orchestrator.restart(id);
    expect(store.agent(id)?.context).toBeUndefined();
    expect(await turn()).toBeUndefined();
  });

  it("a new task's fresh session drops the old task's figure", async () => {
    const { store, id, turn } = team([[session("s1"), used(50_000), size], []]);
    await turn();
    // The session was for another task than the one the agent holds now.
    store.updateAgent(id, { sessionTaskId: "task_old", taskId: "task_new" });
    expect(store.agent(id)?.context?.used).toBe(50_000);
    expect(await turn()).toBeUndefined();
  });

  it("incomplete usage mid-session turns the figure to Unknown, never a stale percentage", async () => {
    const { turn } = team([[session("s1"), used(50_000), size], [session("s1"), used(null)]]);
    await turn();
    const after = await turn();
    expect(after?.used).toBeNull();
    expect(contextLeft(after).text).toBe("Unknown");
  });

  it("a usage figure above the window never shows a negative amount", async () => {
    const { turn } = team([[session("s1"), used(250_000), size]]);
    const shown = contextLeft(await turn());
    expect(shown.text).toBe("0% left");
    expect(shown.detail).not.toContain("-");
  });
});
