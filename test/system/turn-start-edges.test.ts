// Edge cases for where a turn starts: a worker whose record changed after the
// turn was queued, Cubicle stopped while a removal is held, a worker's desk
// that can't be made, and the lead. No sleeps; the race is a held removeDesk.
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
let gates: Map<string, Promise<void>>;

beforeEach(() => {
  ws = new MemoryWorkspace();
  store = Store.load(initialState("repo", 2, true, undefined, { qa: { enabled: true, name: "Margaret" } }), null);
  requests = [];
  gates = new Map();
  const runtime: AgentRuntime = {
    name: "recorder",
    async *runTurn(request: TurnRequest) {
      requests.push({ ...request, agent: { ...request.agent } });
      await gates.get(request.agent.id);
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

const spec = { description: "Context.", goal: "Theme switch", acceptance: ["It switches"], risk: "low" as const };
const handoff = { title: "Add theme switch", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "theme.test.ts" }] };
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const turnsOf = (id: string) => requests.filter((r) => r.agent.id === id);

async function adaOnATask() {
  await tools.createTask("lead", { ...spec, title: "Add theme switch" });
  const task = store.tasks()[0]!;
  await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
  await orchestrator.whenIdle();
  return store.task(task.id)!;
}

describe("turn start edge cases", () => {
  it("hands the runtime the worker's task as it is at turn start, not as it was when the turn was queued", async () => {
    const task = await adaOnATask();
    let open = () => {};
    gates.set("ada", new Promise<void>((resolve) => (open = resolve)));
    orchestrator.notify("ada", "human", "First.");
    await settle();
    orchestrator.notify("ada", "human", "Second."); // queued while the first runs
    store.updateAgent("ada", { taskId: "task_other" }); // her task changes before it starts
    gates.delete("ada");
    open();
    await orchestrator.whenIdle();
    const last = turnsOf("ada").at(-1)!;
    expect(turnsOf("ada").length).toBeGreaterThanOrEqual(2);
    expect(last.agent.taskId).toBe("task_other");
    expect(last.agent.branch).toBe(task.branch);
  });

  it("does not start a queued turn when Cubicle is stopped while the removal is held", async () => {
    await tools.createTask("lead", { ...spec, title: "Add theme switch" });
    const task = store.tasks()[0]!;
    await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    ws.commit(store.task(task.id)!.branch!, "Add theme switch", ["src/theme.ts"]);
    await tools.openPullRequest("ada", handoff);
    let open = () => {};
    gates.set("margaret", new Promise<void>((resolve) => (open = resolve)));
    await settle();
    orchestrator.notify("margaret", "Cubicle", "More.");
    const removal = ws.holdRemoveDesk();
    ws.merge(store.task(task.id)!.prUrl!);
    const sync = tools.syncPullRequests();
    await removal.started;
    const before = turnsOf("margaret").length;
    open();
    await settle();
    orchestrator.stop();
    removal.release();
    await sync;
    await orchestrator.whenIdle();
    expect(turnsOf("margaret")).toHaveLength(before);
  });

  it("keeps the lead in the repo root even with a desk removal held for another agent", async () => {
    const removal = ws.holdRemoveDesk();
    void ws.removeDesk("Ada");
    await removal.started;
    orchestrator.notify("lead", "human", "Hi.");
    await settle();
    removal.release();
    await orchestrator.whenIdle();
    expect(turnsOf("lead").at(-1)!.cwd).toBe(ws.root);
  });
});
