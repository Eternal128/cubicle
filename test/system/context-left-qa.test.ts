// QA checks for "context left": raw stream-json lines through to the drawer's words.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { ToolHost } from "../../src/server/core/tool-host.js";
import { CodexParser } from "../../src/server/runtime/codex-parser.js";
import { ScriptedRuntime } from "../../src/server/runtime/scripted.js";
import { StreamParser } from "../../src/server/runtime/stream-parser.js";
import type { AgentEvent, AgentRuntime } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import type { ContextUsage } from "../../src/shared/types.js";
import { AgentDrawer } from "../../src/web/panels/AgentDrawer.js";

const init = JSON.stringify({ type: "system", subtype: "init", session_id: "s1" });
const reply = (input: number, parent: string | null = null) =>
  JSON.stringify({
    type: "assistant",
    parent_tool_use_id: parent,
    message: { model: "m", content: [], usage: { input_tokens: input, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 9 } },
  });
const result = (subtype = "success") =>
  JSON.stringify({ type: "result", subtype, total_cost_usd: 0, modelUsage: { m: { contextWindow: 200_000 } } });

/** Runs each list of lines as one turn and returns the agent's figure after each. */
async function figures(...turns: string[][]) {
  const store = Store.load(initialState("repo", 1, true), null);
  const runtime: AgentRuntime = {
    name: "lines",
    async *runTurn() {
      const parser = new StreamParser();
      for (const line of turns.shift() ?? []) yield* parser.feed(line) as AgentEvent[];
    },
  };
  const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), { turnBudgetUsd: 1, agentBudgetUsd: 5, mcpUrl: () => "", mcpToken: () => "" });
  const id = store.workers()[0]!.id;
  orchestrator.start();
  const seen: (ContextUsage | undefined)[] = [];
  while (turns.length > 0) {
    orchestrator.notify(id, "human", "Go");
    await orchestrator.whenIdle();
    seen.push(store.agent(id)?.context);
  }
  return seen;
}

describe("context from stream lines to the agent", () => {
  it("keeps the main agent's figure and window when a subagent replies later", async () => {
    const [figure] = await figures([init, reply(50_000), reply(900, "toolu_1"), result()]);
    expect(figure).toEqual({ used: 50_000, model: "m", window: 200_000 });
  });

  it("takes the latest request, not the sum, and follows compaction down", async () => {
    const seen = await figures([init, reply(90_000), reply(160_000), result()], [init, reply(30_000), result()]);
    expect(seen.map((c) => c?.used)).toEqual([160_000, 30_000]);
  });

  it("still learns the window size from a turn that ends in an error", async () => {
    const [figure] = await figures([init, reply(10), result("error_max_turns")]);
    expect(figure?.window).toBe(200_000);
  });

  it("reads nothing from Codex's running totals", () => {
    const events = new CodexParser().feed(
      JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, cached_input_tokens: 1, output_tokens: 2 } }),
    );
    expect(events.filter((e) => e.type.startsWith("context"))).toEqual([]);
  });
});

describe("the agent drawer", () => {
  const drawer = (context?: ContextUsage) => {
    const state = initialState("repo", 1, true);
    const agent = state.agents[1]!;
    if (context) agent.context = context;
    const html = renderToStaticMarkup(createElement(AgentDrawer, { state, agentId: agent.id, onClose: () => {} }));
    return /<div class="stat-context">(.*?)<\/div>/.exec(html)?.[1] ?? "";
  };

  it("shows context left once reported", () => {
    expect(drawer({ used: 50_000, model: "m", window: 200_000 })).toContain("75% left");
  });

  it.each([
    ["nothing was reported", undefined],
    ["usage is missing", { used: null, model: "m", window: 200_000 }],
    ["the window size is missing", { used: 10, model: "m", window: null }],
  ])("says Unknown, with no percentage, when %s", (_, context) => {
    const stat = drawer(context);
    expect(stat).toContain("Unknown");
    expect(stat).not.toContain("%");
  });
});

describe("the demo", () => {
  it("reports a figure the agent still has after its turn", async () => {
    const store = Store.load(initialState("repo", 1, true), null);
    const workspace = new MemoryWorkspace();
    // A worker with no task calls no tools, so none are needed (and no server, so no port).
    const runtime = new ScriptedRuntime({ store, workspace, tools: () => ({}) as ToolHost, stepMs: 0 });
    const orchestrator = new Orchestrator(store, runtime, workspace, { turnBudgetUsd: 1, agentBudgetUsd: 5, mcpUrl: () => "", mcpToken: () => "" });
    const id = store.workers()[0]!.id;
    orchestrator.start();
    orchestrator.notify(id, "human", "Hello");
    await orchestrator.whenIdle();
    expect(store.agent(id)?.context).toEqual({ used: 24_000, model: "demo", window: 200_000 });
  });
});
