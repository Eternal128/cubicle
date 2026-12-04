// QA's extra checks on where a turn starts: a worker with no branch, a lobby
// that can't be made, and a desk gone for a worker whose task changed. No sleeps.
import { beforeEach, describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { AgentRuntime, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

let store: Store;
let tools: ToolHost;
let orchestrator: Orchestrator;
let ws: MemoryWorkspace;
let requests: TurnRequest[];

beforeEach(() => {
  ws = new MemoryWorkspace();
  store = Store.load(initialState("repo", 2, true), null);
  requests = [];
  const runtime: AgentRuntime = {
    name: "recorder",
    async *runTurn(request: TurnRequest) {
      requests.push({ ...request, agent: { ...request.agent } });
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  orchestrator = new Orchestrator(store, runtime, ws, {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    afterTurn: (agentId) => tools.afterTurn(agentId),
    deskSettled: (agentId) => tools.deskSettled(agentId),
  });
  tools = new ToolHost(store, ws, (agentId, from, text, messageId, options) => orchestrator.notify(agentId, from, text, messageId, options), { approvePlans: () => false });
  orchestrator.start();
});

describe("where a turn starts (QA)", () => {
  it("starts a worker with no branch in the lobby and makes no desk", async () => {
    orchestrator.notify("ada", "human", "Hello.");
    await orchestrator.whenIdle();
    expect(requests.at(-1)).toMatchObject({ cwd: await ws.lobbyPath("Ada"), agent: { branch: null } });
    expect(ws.calls.filter((c) => c.startsWith("createDesk"))).toEqual([]);
  });

  it("starts the next turn in the lobby when the worker's desk was removed and branch cleared", async () => {
    await tools.createTask("lead", { description: "Context.", goal: "Goal", acceptance: ["a"], risk: "low", title: "Task one" });
    const task = store.tasks()[0]!;
    await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    await orchestrator.whenIdle();
    await ws.removeDesk("Ada");
    store.updateAgent("ada", { taskId: null, branch: null });
    orchestrator.notify("ada", "human", "Anything else?");
    await orchestrator.whenIdle();
    expect(requests.at(-1)).toMatchObject({ cwd: await ws.lobbyPath("Ada"), agent: { taskId: null, branch: null } });
    expect(store.agent("ada")!.status).not.toBe("error");
  });

  it("never starts a turn in a desk path that no longer exists", async () => {
    await tools.createTask("lead", { description: "Context.", goal: "Goal", acceptance: ["a"], risk: "low", title: "Task one" });
    const task = store.tasks()[0]!;
    await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    await orchestrator.whenIdle();
    ws.desks.delete("Ada");
    orchestrator.notify("ada", "human", "Again.");
    await orchestrator.whenIdle();
    const cwd = requests.at(-1)!.cwd;
    expect([...ws.desks.values()].map((d) => d.path)).toContain(cwd);
  });
});
