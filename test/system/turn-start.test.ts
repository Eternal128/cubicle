// Where a turn starts. The folder is worked out from the agent's record at the
// moment the turn begins, after any desk removal that's under way, so a turn
// never starts in a desk that was just taken away (the SDK's spawn failed with
// ENOENT on it). No sleeps: the race is a removeDesk the test holds open.
import { beforeEach, describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { AgentRuntime, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

let app: { store: Store; tools: ToolHost; orchestrator: Orchestrator };
let ws: MemoryWorkspace;
let requests: TurnRequest[];
/** Turns by agent id wait here until the test opens the gate. */
let gates: Map<string, Promise<void>>;
/** Agents whose turns fail to start (the runtime throws before it yields anything). */
let failing: Set<string>;

beforeEach(() => {
  ws = new MemoryWorkspace();
  failing = new Set();
  const store = Store.load(initialState("repo", 2, true, undefined, { qa: { enabled: true, name: "Margaret" } }), null);
  requests = [];
  gates = new Map();
  const runtime: AgentRuntime = {
    name: "recorder",
    async *runTurn(request: TurnRequest) {
      requests.push({ ...request, agent: { ...request.agent } });
      await gates.get(request.agent.id);
      if (failing.has(request.agent.id)) throw new Error("spawn failed (test)");
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  let tools: ToolHost;
  const orchestrator = new Orchestrator(store, runtime, ws, {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    afterTurn: (agentId) => tools.afterTurn(agentId),
    deskSettled: (agentId) => tools.deskSettled(agentId),
  });
  tools = new ToolHost(store, ws, (agentId, from, text, messageId, options) => orchestrator.notify(agentId, from, text, messageId, options), { approvePlans: () => false });
  app = { store, tools, orchestrator };
  orchestrator.start();
});

const spec = { description: "Context.", goal: "Theme switch", acceptance: ["It switches"], risk: "low" as const };
const handoff = { title: "Add theme switch", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "theme.test.ts" }] };

/** A task Ada built and handed to checks: Margaret (QA) holds it. */
async function inQa() {
  await app.tools.createTask("lead", { ...spec, title: "Add theme switch" });
  const task = app.store.tasks().find((t) => t.title === "Add theme switch")!;
  await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
  ws.commit(app.store.task(task.id)!.branch!, "Add theme switch", ["src/theme.ts"]);
  await app.tools.openPullRequest("ada", handoff);
  return app.store.task(task.id)!;
}

const turnsOf = (agentId: string) => requests.filter((r) => r.agent.id === agentId);

/** Lets promise callbacks run; nothing waits on a clock. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function holdMargaretsFirstTurn() {
  let open = () => {};
  gates.set("margaret", new Promise<void>((resolve) => (open = resolve)));
  return open;
}

describe("where a turn starts", () => {
  it("starts a released checker's queued turn in the lobby, not the desk being removed, with the current record", async () => {
    const task = await inQa();
    const firstTurnEnds = holdMargaretsFirstTurn();
    await settle();
    expect(turnsOf("margaret").at(-1)).toMatchObject({ agent: { id: "margaret", taskId: task.id, branch: task.branch } });
    app.orchestrator.notify("margaret", "Cubicle", "One more thing."); // queued behind the running turn

    const removal = ws.holdRemoveDesk();
    const fromRelease = ws.calls.length;
    ws.merge(task.prUrl!);
    const sync = app.tools.syncPullRequests(); // abandons the checks: releases Margaret, removes her desk (held open)
    await removal.started;
    expect(app.store.agent("margaret")).toMatchObject({ taskId: null, branch: null });

    firstTurnEnds();
    await settle();
    await settle();
    expect(turnsOf("margaret")).toHaveLength(1); // the next turn waits for the removal
    removal.release();
    await sync;
    await app.orchestrator.whenIdle();

    expect(turnsOf("margaret")).toHaveLength(2);
    const second = turnsOf("margaret")[1]!;
    expect(second.cwd).toBe(await ws.lobbyPath("Margaret"));
    expect(second.agent).toMatchObject({ taskId: null, branch: null }); // as of turn start, not as scheduled
    expect(ws.calls.slice(fromRelease).filter((c) => c.startsWith("createDesk Margaret"))).toEqual([]); // no desk made after it went
    expect(app.store.agent("margaret")!.status).not.toBe("error");
  });

  it("gives two turns queued back to back for the same released checker the lobby, one after the other", async () => {
    const task = await inQa();
    const firstTurnEnds = holdMargaretsFirstTurn();
    app.orchestrator.notify("margaret", "Cubicle", "One.");
    const removal = ws.holdRemoveDesk();
    ws.merge(task.prUrl!);
    const sync = app.tools.syncPullRequests();
    await removal.started;
    firstTurnEnds();
    removal.release();
    await sync;
    await app.orchestrator.whenIdle();
    app.orchestrator.notify("margaret", "Cubicle", "Two.");
    await app.orchestrator.whenIdle();
    expect(turnsOf("margaret").slice(1).map((r) => r.cwd)).toEqual([await ws.lobbyPath("Margaret"), await ws.lobbyPath("Margaret")]);
  });

  it("recreates the desk of an agent that still has a branch when its folder is gone", async () => {
    await app.tools.createTask("lead", { ...spec, title: "Add theme switch" });
    const task = app.store.tasks()[0]!;
    await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    await app.orchestrator.whenIdle();
    ws.desks.delete("Ada"); // the folder is gone
    ws.calls.length = 0;

    app.orchestrator.notify("ada", "human", "Carry on.");
    await app.orchestrator.whenIdle();

    expect(ws.calls).toContain(`createDesk Ada ${task.branch}`);
    expect(ws.desks.get("Ada")?.branch).toBe(task.branch);
    expect(requests.at(-1)).toMatchObject({ cwd: ws.desks.get("Ada")!.path, agent: { taskId: task.id, branch: task.branch } });
    expect(app.store.agent("ada")!.status).not.toBe("error");
  });

  it("leaves the lead in the repo root", async () => {
    app.orchestrator.notify("lead", "human", "Hello.");
    await app.orchestrator.whenIdle();
    expect(requests.at(-1)!.cwd).toBe(ws.root);
  });

  it("does not start a turn that was stopped while it waited for the removal", async () => {
    const task = await inQa();
    const firstTurnEnds = holdMargaretsFirstTurn();
    app.orchestrator.notify("margaret", "Cubicle", "One more thing.");
    const removal = ws.holdRemoveDesk();
    ws.merge(task.prUrl!);
    const sync = app.tools.syncPullRequests();
    await removal.started;
    firstTurnEnds();
    await settle();
    app.orchestrator.pause("margaret");
    removal.release();
    await sync;
    await app.orchestrator.whenIdle();
    expect(turnsOf("margaret")).toHaveLength(1);
    expect(app.store.agent("margaret")).toMatchObject({ status: "off", paused: true });
  });

  it("doesn't put mail back for a checker removed while her turn waited for the removal", async () => {
    const task = await inQa();
    const firstTurnEnds = holdMargaretsFirstTurn();
    app.orchestrator.notify("margaret", "Cubicle", "One more thing.");
    const removal = ws.holdRemoveDesk();
    ws.merge(task.prUrl!);
    const sync = app.tools.syncPullRequests();
    await removal.started;
    firstTurnEnds();
    await settle();
    // Settings takes QA off the team: what applySettings does.
    app.orchestrator.forget("margaret");
    app.store.replaceWorkers(app.store.workers(), []);
    removal.release();
    await sync;
    await settle();
    await settle();
    expect(app.orchestrator.pendingMail("margaret")).toBe(0);
    await app.orchestrator.whenIdle(); // the team can still go quiet
  });
});

describe("a turn that fails to start", () => {
  it("doesn't leave a checker in error holding a check marked running", async () => {
    const task = await inQa();
    const firstTurnEnds = holdMargaretsFirstTurn();
    app.orchestrator.notify("margaret", "Cubicle", "One more thing.");
    ws.failCreateDesk = 1; // her next turn can't get its desk
    firstTurnEnds();
    await app.orchestrator.whenIdle();

    const margaret = app.store.agent("margaret")!;
    const check = app.store.task(task.id)!.checks!.find((c) => c.gate === "qa")!;
    expect(margaret.status).not.toBe("error");
    // One failure: the check is handed to her again and she holds it.
    expect(check.status).toBe("running");
    expect(margaret.taskId).toBe(task.id);
    expect(app.store.snapshot().log.some((l) => l.agentId === "margaret" && l.kind === "error")).toBe(true);
  });

  it("stops handing a check to a checker whose turns keep failing, and leaves her in error", async () => {
    failing.add("margaret"); // her runtime can't start, every time
    const task = await inQa();
    await app.orchestrator.whenIdle();

    const margaret = app.store.agent("margaret")!;
    const check = app.store.task(task.id)!.checks!.find((c) => c.gate === "qa")!;
    expect(turnsOf("margaret")).toHaveLength(2); // the first, one retry, then it stops
    expect(check).toMatchObject({ status: "pending", note: "Waiting: Margaret's turns keep failing" });
    expect(margaret).toMatchObject({ status: "error", taskId: null, branch: null });

    // A later sync doesn't hand it to her while she's in error.
    await app.tools.reconcileChecks();
    await app.orchestrator.whenIdle();
    expect(turnsOf("margaret")).toHaveLength(2);
    expect(app.store.task(task.id)!.checks!.find((c) => c.gate === "qa")!.status).toBe("pending");
  });

  it("still hands the next check to a checker whose turn failed after she'd reported (she holds nothing)", async () => {
    const first = await inQa();
    const firstTurnEnds = holdMargaretsFirstTurn();
    await settle();
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." }); // frees her
    failing.add("margaret"); // then her turn ends in error
    firstTurnEnds();
    await app.orchestrator.whenIdle();
    expect(app.store.agent("margaret")).toMatchObject({ status: "error", taskId: null });
    expect(ws.desks.has("Margaret")).toBe(false); // the turn's over, so her desk went, error or not
    failing.delete("margaret");

    const bob = app.store.workers().find((w) => w.name !== "Ada")!;
    await app.tools.createTask("lead", { ...spec, title: "Add font picker" });
    const second = app.store.tasks().find((t) => t.title === "Add font picker")!;
    await app.tools.assignTask("lead", { taskId: second.id, workerName: bob.name });
    ws.commit(app.store.task(second.id)!.branch!, "Add font picker", ["src/font.ts"]);
    await app.tools.openPullRequest(bob.id, { ...handoff, title: "Add font picker" });
    await app.orchestrator.whenIdle();

    expect(app.store.task(first.id)!.status).not.toBe("checks");
    expect(app.store.agent("margaret")!.taskId).toBe(second.id);
    expect(app.store.task(second.id)!.checks!.find((c) => c.gate === "qa")!.status).toBe("running");
  });

  it("tells you where uncommitted work went when a failed check's desk is cleared", async () => {
    failing.add("margaret");
    await inQa();
    ws.dirty.set("Margaret", ["src/theme.edge.test.ts"]);
    await app.orchestrator.whenIdle();
    const told = app.store.snapshot().messages.filter((m) => m.to === "human").map((m) => m.text);
    expect(told.some((t) => /Margaret left 1 uncommitted files .* Cubicle saved them/.test(t))).toBe(true);
  });

  it("stays bounded when her desk can never be made", async () => {
    await app.tools.createTask("lead", { ...spec, title: "Add theme switch" });
    const task = app.store.tasks()[0]!;
    await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    ws.commit(app.store.task(task.id)!.branch!, "Add theme switch", ["src/theme.ts"]);
    ws.failCreateDesk = 1000; // every desk Margaret asks for fails
    await app.tools.openPullRequest("ada", handoff);
    await app.orchestrator.whenIdle();

    const check = app.store.task(task.id)!.checks!.find((c) => c.gate === "qa")!;
    expect(turnsOf("margaret")).toHaveLength(0); // she never got the check, so she never started a turn
    expect(check.status).toBe("pending"); // never "running" with nobody on it
    expect(app.store.agent("margaret")!.taskId).toBeNull();
  });
});
