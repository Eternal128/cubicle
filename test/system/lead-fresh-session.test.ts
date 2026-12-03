// The lead keeps one session, which grows until a turn hits the per-turn cap.
// Cubicle gives it a fresh session, with the board re-sent, once a turn costs
// more than a share of the cap, and recovers (idle, not in error) from a turn
// that hit the cap. A fresh session that hits the cap too is still an error.
import { describe, expect, it } from "vitest";
import { TURN_CAP_MESSAGE } from "../../src/shared/cost-profiles.js";
import { LEAD_FRESH_SESSION_SHARE, Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { AgentEvent, AgentRuntime, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

const CAP = 4;
const BOARD = "- task_1 [Backlog] \"Toggle\" (assignee: nobody)\n\nWorkers: Linus (Backend): free";

/** Each turn plays the next script: its cost, and whether it hits the cap. */
function team(script: ({ cost: number | null; capped?: boolean })[]) {
  const store = Store.load(initialState("repo", 1, true), null);
  const turns: TurnRequest[] = [];
  let sessions = 0;
  const runtime: AgentRuntime = {
    name: "script",
    async *runTurn(request: TurnRequest) {
      const step = script[turns.length] ?? { cost: 0 };
      turns.push(request);
      yield { type: "session", sessionId: request.agent.sessionId ?? `s${++sessions}` } as AgentEvent;
      if (step.capped) yield { type: "error", message: TURN_CAP_MESSAGE };
      // A running session total: each resumed turn reports what came before it too.
      yield { type: "done", costUsd: step.cost, sessionTotal: true, summary: null };
    },
  };
  const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), {
    turnBudgetUsd: CAP,
    agentBudgetUsd: 50,
    mcpUrl: () => "",
    mcpToken: () => "",
    boardText: () => BOARD,
  });
  orchestrator.start();
  return { store, orchestrator, turns };
}

const lead = (store: Store) => store.agent("lead")!;
const logs = (store: Store) => store.snapshot().log.filter((l) => l.agentId === "lead").map((l) => l.text);

describe("the lead's fresh session", () => {
  it("starts one, with the board first, once a turn costs more than the share of the cap", async () => {
    const { store, orchestrator, turns } = team([{ cost: CAP * LEAD_FRESH_SESSION_SHARE + 0.5 }, { cost: 0.1 }]);
    orchestrator.notify("lead", "human", "First");
    await orchestrator.whenIdle();
    expect(lead(store).sessionId).toBeNull();
    expect(logs(store)).toContain(`Fresh session: last turn cost $2.50 of the $${CAP.toFixed(2)} turn cap`);

    orchestrator.notify("lead", "human", "Second");
    await orchestrator.whenIdle();
    expect(turns[1]!.agent.sessionId).toBeNull();
    // The board is the first item in the inbox, ahead of the mail (as the task re-send after a compaction is).
    expect(turns[1]!.prompt.startsWith("New in your inbox:\n\nFrom Cubicle:\nYour session was reset")).toBe(true);
    expect(turns[1]!.prompt).toContain(BOARD);
    expect(turns[1]!.prompt.indexOf(BOARD)).toBeLessThan(turns[1]!.prompt.indexOf("Second"));
    expect(lead(store).sessionId).toBe("s2");
  });

  it("keeps the session for a turn exactly at the share, or with no cost reported", async () => {
    const { store, orchestrator, turns } = team([{ cost: CAP * LEAD_FRESH_SESSION_SHARE }, { cost: null }, { cost: 0 }]);
    for (const text of ["a", "b", "c"]) {
      orchestrator.notify("lead", "human", text);
      await orchestrator.whenIdle();
    }
    expect(turns.map((t) => t.agent.sessionId)).toEqual([null, "s1", "s1"]);
    expect(turns[1]!.prompt.startsWith("New in your inbox")).toBe(true);
    expect(logs(store).some((t) => t.startsWith("Fresh session"))).toBe(false);
  });

  it("recovers from a capped turn: idle, a fresh session, and the unread mail delivered next", async () => {
    const { store, orchestrator, turns } = team([{ cost: 4, capped: true }, { cost: 0.1 }]);
    orchestrator.notify("lead", "human", "Plan the work");
    await orchestrator.whenIdle();
    expect(lead(store).status).toBe("idle");
    expect(lead(store).sessionId).toBeNull();
    expect(turns).toHaveLength(1); // no retry straight away

    orchestrator.notify("lead", "human", "Any news?");
    await orchestrator.whenIdle();
    expect(turns[1]!.agent.sessionId).toBeNull();
    expect(turns[1]!.prompt).toContain(BOARD);
    expect(turns[1]!.prompt).toContain("Plan the work");
    expect(turns[1]!.prompt).toContain("Any news?");
  });

  it("goes to error when a fresh session hits the cap too, and doesn't reset in a loop", async () => {
    const { store, orchestrator, turns } = team([{ cost: 4, capped: true }, { cost: 4, capped: true }]);
    orchestrator.notify("lead", "human", "one");
    await orchestrator.whenIdle();
    orchestrator.notify("lead", "human", "two");
    await orchestrator.whenIdle();
    expect(lead(store).status).toBe("error");
    expect(turns).toHaveLength(2);
  });

  it("uses the cap Settings set last", async () => {
    const { store, orchestrator, turns } = team([{ cost: 2.5 }, { cost: 5 }]);
    orchestrator.setBudgets(10, 50); // $2.50 is now under half the cap
    orchestrator.notify("lead", "human", "a");
    await orchestrator.whenIdle();
    expect(lead(store).sessionId).toBe("s1");
    orchestrator.setBudgets(4, 50); // and over half of this one (the session total is still $2.50)
    orchestrator.notify("lead", "human", "b");
    await orchestrator.whenIdle();
    expect(turns).toHaveLength(2);
    expect(lead(store).sessionId).toBeNull();
  });
});
