// The cost profile in a running team: each turn gets its role's model and
// effort, a builder whose work came back thinks harder, and a builder or
// checker starting a different task starts a fresh Claude Code session
// instead of re-reading every earlier task on every step.
import { describe, expect, it } from "vitest";
import type { CostProfile } from "../../src/shared/cost-profiles.js";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import type { AgentRuntime, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

/** A runtime that records each turn and reports a new session when it starts one. */
function recorder() {
  const turns: TurnRequest[] = [];
  let sessions = 0;
  const runtime: AgentRuntime = {
    name: "recorder",
    async *runTurn(request: TurnRequest) {
      turns.push(request);
      yield { type: "session", sessionId: request.agent.sessionId ?? `s${++sessions}` };
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  return { runtime, turns };
}

function team(profile?: CostProfile) {
  const store = Store.load(initialState("repo", 1, true), null);
  const { runtime, turns } = recorder();
  const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    ...(profile ? { costPolicy: () => ({ profile, teamModel: null }) } : {}),
  });
  orchestrator.start();
  const worker = store.workers()[0]!;
  return { store, orchestrator, turns, worker };
}

describe("cost profiles in a running team", () => {
  it("give each turn its role's model and effort", async () => {
    const { orchestrator, turns, worker } = team("balanced");
    orchestrator.notify("lead", "human", "Add a dark mode toggle");
    orchestrator.notify(worker.id, "lead", "Hello");
    await orchestrator.whenIdle();
    expect(turns.find((t) => t.agent.role === "lead")!.spend).toEqual({ model: "opus", effort: "high" });
    expect(turns.find((t) => t.agent.role === "worker")!.spend).toEqual({ model: "sonnet", effort: "medium" });
  });

  it("send no spend without a profile, as before", async () => {
    const { orchestrator, turns } = team();
    orchestrator.notify("lead", "human", "Add a dark mode toggle");
    await orchestrator.whenIdle();
    expect(turns[0]!.spend).toBeUndefined();
  });

  it("raise a builder's effort once its work is sent back", async () => {
    const { store, orchestrator, turns, worker } = team("balanced");
    const task = store.addTask("Toggle", "Add a toggle");
    store.updateTask(task.id, { qa: { passed: false } as never });
    store.updateAgent(worker.id, { taskId: task.id });
    orchestrator.notify(worker.id, "Margaret", "Your tests fail");
    await orchestrator.whenIdle();
    expect(turns.at(-1)!.spend).toEqual({ model: "sonnet", effort: "high" });
  });

  it("keep a builder's session within a task and start a fresh one for the next task", async () => {
    const { store, orchestrator, turns, worker } = team("balanced");
    const first = store.addTask("First", "One");
    const second = store.addTask("Second", "Two");

    store.updateAgent(worker.id, { taskId: first.id });
    orchestrator.notify(worker.id, "lead", "Start the first task");
    await orchestrator.whenIdle();
    const session = store.agent(worker.id)!.sessionId;
    expect(session).toBeTruthy();
    expect(store.agent(worker.id)!.sessionTaskId).toBe(first.id);

    orchestrator.notify(worker.id, "Edsger", "Please fix the naming");
    await orchestrator.whenIdle();
    expect(turns.at(-1)!.agent.sessionId).toBe(session); // same task: it remembers

    store.updateAgent(worker.id, { taskId: second.id });
    orchestrator.notify(worker.id, "lead", "Start the second task");
    await orchestrator.whenIdle();
    expect(turns.at(-1)!.agent.sessionId).toBeNull(); // new task: a clean start
    expect(store.agent(worker.id)!.sessionId).not.toBe(session);
    expect(store.agent(worker.id)!.sessionTaskId).toBe(second.id);
  });

  it("keep a session from before tasks were tracked, and the lead's session always", async () => {
    const { store, orchestrator, turns, worker } = team("balanced");
    const task = store.addTask("Old", "From before the upgrade");
    store.updateAgent(worker.id, { taskId: task.id, sessionId: "old-session" });
    orchestrator.notify(worker.id, "Cubicle", "Carry on");
    store.updateAgent("lead", { sessionId: "lead-session" });
    orchestrator.notify("lead", "human", "Anything else?");
    await orchestrator.whenIdle();
    expect(turns.find((t) => t.agent.id === worker.id)!.agent.sessionId).toBe("old-session");
    expect(turns.find((t) => t.agent.id === "lead")!.agent.sessionId).toBe("lead-session");
  });
});
