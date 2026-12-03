// The mail a capped lead turn leaves behind: what was delivered into it, and
// Ask and Build kept apart, reach the fresh session's turn. The context gauge
// starts over with the session.
import { describe, expect, it } from "vitest";
import { TURN_CAP_MESSAGE } from "../../src/shared/cost-profiles.js";
import { LEAD_FRESH_SESSION_SHARE, Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { AgentEvent, AgentRuntime, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

const CAP = 4;
const BOARD = "BOARD-TEXT";

/** A lead whose runtime takes live messages; each turn plays `play`, and the lead's askOnly is noted as it starts. */
function team(play: (request: TurnRequest, n: number, orchestrator: Orchestrator) => AsyncGenerator<AgentEvent>) {
  const store = Store.load(initialState("repo", 1, true), null);
  const turns: TurnRequest[] = [];
  const askOnly: boolean[] = [];
  const delivered: string[] = [];
  const runtime: AgentRuntime = {
    name: "script",
    runTurn(request: TurnRequest) {
      turns.push(request);
      askOnly.push(store.agent("lead")!.askOnly === true);
      return play(request, turns.length - 1, orchestrator);
    },
    deliver(_agentId, _messageId, text) {
      delivered.push(text);
      return true;
    },
  };
  const orchestrator: Orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), {
    turnBudgetUsd: CAP,
    agentBudgetUsd: 50,
    mcpUrl: () => "",
    mcpToken: () => "",
    boardText: () => BOARD,
  });
  orchestrator.start();
  return { store, orchestrator, turns, askOnly, delivered };
}

describe("a capped lead turn's mail", () => {
  it("includes a message delivered into it mid-turn: the turn may never have read it", async () => {
    const { orchestrator, turns, delivered } = team(async function* (request, n, o) {
      yield { type: "session", sessionId: request.agent.sessionId ?? `s${n + 1}` };
      if (n === 0) {
        o.notify("lead", "human", "Also add a footer");
        yield { type: "error", message: TURN_CAP_MESSAGE };
      } else yield { type: "done", costUsd: 0.1, summary: null };
    });
    orchestrator.notify("lead", "human", "Plan the work");
    await orchestrator.whenIdle();
    expect(delivered).toHaveLength(1); // it went into the capped turn
    expect(turns).toHaveLength(2);
    expect(turns[1]!.prompt).toContain("Plan the work");
    expect(turns[1]!.prompt).toContain("Also add a footer");
  });

  it("starts the fresh turn as a Build turn, and leaves a waiting Ask for a turn of its own", async () => {
    const { orchestrator, turns, askOnly } = team(async function* (request, n, o) {
      yield { type: "session", sessionId: request.agent.sessionId ?? `s${n + 1}` };
      if (n === 0) {
        // An Ask doesn't go live into a Build turn: it waits in the inbox.
        o.notify("lead", "human", "What's the status?", undefined, { mode: "ask" });
        yield { type: "error", message: TURN_CAP_MESSAGE };
      } else yield { type: "done", costUsd: 0.1, summary: null };
    });
    orchestrator.notify("lead", "human", "Plan the work", undefined, { mode: "build" });
    await orchestrator.whenIdle();
    expect(turns).toHaveLength(3);
    expect(turns[1]!.prompt).toContain("Plan the work");
    expect(turns[1]!.prompt).not.toContain("What's the status?");
    expect(askOnly[1]).toBe(false);
    expect(turns[2]!.prompt).toContain("What's the status?");
    expect(askOnly[2]).toBe(true);
  });

  it("keeps an Ask an Ask when that's what the capped turn was given", async () => {
    const { orchestrator, turns, askOnly } = team(async function* (request, n) {
      yield { type: "session", sessionId: request.agent.sessionId ?? `s${n + 1}` };
      if (n === 0) yield { type: "error", message: TURN_CAP_MESSAGE };
      else yield { type: "done", costUsd: 0.1, summary: null };
    });
    orchestrator.notify("lead", "human", "Why is the build slow?", undefined, { mode: "ask" });
    await orchestrator.whenIdle();
    expect(turns).toHaveLength(2);
    expect(askOnly).toEqual([true, true]);
  });
});

describe("the context gauge on a fresh session", () => {
  it("starts over: while the lead waits for its next turn, the old session's use isn't shown", async () => {
    const { store, orchestrator } = team(async function* (request, n) {
      yield { type: "session", sessionId: request.agent.sessionId ?? `s${n + 1}` };
      yield { type: "context", used: 180_000, model: "claude-opus-5-5" };
      yield { type: "done", costUsd: CAP * LEAD_FRESH_SESSION_SHARE + 0.5, sessionTotal: true, summary: null };
    });
    orchestrator.notify("lead", "human", "Plan the work");
    await orchestrator.whenIdle();
    expect(store.agent("lead")).toMatchObject({ status: "idle", sessionId: null });
    expect(store.agent("lead")!.context).toBeUndefined();
  });
});
