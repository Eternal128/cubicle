// An agent's context figure: reported through its turns, cleared with its
// session, and absent (not broken) in state saved before it existed.
import { expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { AgentEvent, AgentRuntime } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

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
const used = (n: number, model = "m"): AgentEvent => ({ type: "context", used: n, model });
const size: AgentEvent = { type: "context_window", model: "m", window: 200_000 };

it("keeps the window size between turns, but not across models or sessions", async () => {
  const { turn } = team([
    [session("s1"), used(50_000), size],
    [session("s1"), used(20_000)], // after compaction
    [session("s1"), used(30_000, "other")],
    [session("s2")],
  ]);
  expect(await turn()).toEqual({ used: 50_000, model: "m", window: 200_000 });
  expect(await turn()).toEqual({ used: 20_000, model: "m", window: 200_000 });
  expect(await turn()).toEqual({ used: 30_000, model: "other", window: null });
  expect(await turn()).toBeUndefined();
});

it("clears the figure on restart", async () => {
  const { orchestrator, store, id, turn } = team([[session("s1"), used(50_000), size]]);
  await turn();
  orchestrator.restart(id);
  expect(store.agent(id)?.context).toBeUndefined();
});

it("loads saved state with or without the figure", () => {
  const initial = initialState("repo", 1, true);
  const load = (saved: typeof initial) => Store.load(initialState("repo", 1, true), { load: () => saved, save: () => {} });
  expect(load(initial).workers()[0]?.context).toBeUndefined();
  const context = { used: 1, model: "m", window: 2 };
  const saved = { ...initial, agents: initial.agents.map((a) => ({ ...a, context })) };
  expect(load(saved).workers()[0]?.context).toEqual(context);
});
