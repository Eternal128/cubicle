// Edge cases for the lead's fresh session: paused and restarted turns, a capped
// turn that never reports a cost, and a cost that is exactly one cent over.
import { describe, expect, it } from "vitest";
import { TURN_CAP_MESSAGE } from "../../src/shared/cost-profiles.js";
import { LEAD_FRESH_SESSION_SHARE, Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { AgentEvent, AgentRuntime, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

const CAP = 4;
const BOARD = "BOARD-TEXT";

function team(play: (request: TurnRequest, n: number, orchestrator: Orchestrator) => AsyncGenerator<AgentEvent>) {
  const store = Store.load(initialState("repo", 1, true), null);
  const turns: TurnRequest[] = [];
  const runtime: AgentRuntime = {
    name: "script",
    runTurn(request: TurnRequest) {
      turns.push(request);
      return play(request, turns.length - 1, orchestrator);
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
  return { store, orchestrator, turns };
}

const over = CAP * LEAD_FRESH_SESSION_SHARE + 0.01;

describe("the lead's fresh session, edge cases", () => {
  it("doesn't reset when the over-share turn was paused", async () => {
    const { store, orchestrator, turns } = team(async function* (request, _n, o) {
      yield { type: "session", sessionId: "s1" };
      o.pause("lead");
      yield { type: "done", costUsd: over, summary: null };
    });
    orchestrator.notify("lead", "human", "go");
    await orchestrator.whenIdle();
    expect(store.agent("lead")!.sessionId).not.toBeNull();
    expect(store.snapshot().log.some((l) => l.text.startsWith("Fresh session"))).toBe(false);
    expect(turns).toHaveLength(1);
  });

  it("doesn't reset when the over-share turn was restarted", async () => {
    const { store, orchestrator } = team(async function* (_request, n, o) {
      if (n === 0) {
        yield { type: "session", sessionId: "s1" };
        o.restart("lead");
        yield { type: "done", costUsd: over, summary: null };
      }
    });
    orchestrator.notify("lead", "human", "go");
    await orchestrator.whenIdle();
    expect(store.snapshot().log.some((l) => l.text.startsWith("Fresh session"))).toBe(false);
    expect(store.agent("lead")!.status).not.toBe("error");
  });

  it("resets on a capped turn that never reports a cost, and stays out of error", async () => {
    const { store, orchestrator, turns } = team(async function* (request, n) {
      yield { type: "session", sessionId: request.agent.sessionId ?? `s${n + 1}` };
      if (n === 0) yield { type: "error", message: TURN_CAP_MESSAGE };
      else yield { type: "done", costUsd: 0.1, summary: null };
    });
    orchestrator.notify("lead", "human", "first");
    await orchestrator.whenIdle();
    expect(store.agent("lead")!.status).toBe("idle");
    expect(store.agent("lead")!.sessionId).toBeNull();
    expect(turns).toHaveLength(1);

    orchestrator.notify("lead", "human", "second");
    await orchestrator.whenIdle();
    expect(turns[1]!.agent.sessionId).toBeNull();
    expect(turns[1]!.prompt.startsWith("Your session was reset") || turns[1]!.prompt.includes(BOARD)).toBe(true);
    expect(turns[1]!.prompt).toContain("first");
    expect(turns[1]!.prompt).toContain("second");
  });

  it("a normal turn after a reset keeps its session and gets no board", async () => {
    const { store, orchestrator, turns } = team(async function* (request, n) {
      yield { type: "session", sessionId: request.agent.sessionId ?? `s${n + 1}` };
      yield { type: "done", costUsd: n === 0 ? over : 0.1, sessionTotal: true, summary: null };
    });
    for (const text of ["a", "b", "c"]) {
      orchestrator.notify("lead", "human", text);
      await orchestrator.whenIdle();
    }
    expect(turns[1]!.prompt).toContain(BOARD);
    expect(turns[2]!.prompt).not.toContain(BOARD);
    expect(turns[2]!.agent.sessionId).toBe("s2");
    expect(store.agent("lead")!.status).toBe("idle");
  });
});
