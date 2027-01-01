// A checker whose turn ends, or is cut off, before it reports. The task waits
// on that one agent, so each way back to work has to reach them.
import { describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { StallWatch } from "../../src/server/core/stalls.js";
import { type Persistence, Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { AgentRuntime, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { memoryPersistence } from "../helpers.js";

const MINUTE = 60_000;
const EDSGER = { reviewer: { enabled: true, name: "Edsger" } };
const QA = { qa: { enabled: true, name: "Margaret" } };

function office(hired: Parameters<typeof initialState>[4], options: { persistence?: Persistence; workspace?: MemoryWorkspace } = {}) {
  const store = Store.load(initialState("repo", 1, true, undefined, hired), options.persistence ?? null);
  const workspace = options.workspace ?? new MemoryWorkspace();
  const requests: TurnRequest[] = [];
  const runtime: AgentRuntime = {
    name: "says nothing",
    async *runTurn(request) {
      requests.push(request);
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  let tools: ToolHost;
  const orchestrator = new Orchestrator(store, runtime, workspace, {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    afterTurn: (id) => tools.afterTurn(id),
    resumeTestRuns: () => tools.resumeTestRuns(),
  });
  tools = new ToolHost(store, workspace, (...args) => orchestrator.notify(...args), { agentBusy: (id) => orchestrator.isBusy(id) });
  const clock = { now: 0 };
  const watch = new StallWatch(store, { minutes: () => 10, now: () => clock.now, nudge: (id) => tools.nudge(id, "Cubicle") });
  const at = async (ms: number) => {
    clock.now = ms;
    watch.check();
    await orchestrator.whenIdle();
  };
  const promptsOf = (id: string) => requests.filter((r) => r.agent.id === id).map((r) => r.prompt);
  orchestrator.start();
  return { store, tools, orchestrator, workspace, at, promptsOf };
}
type Office = ReturnType<typeof office>;

/** Ada's build, handed to the checker, whose first turn then ends without a report. */
async function silentCheck(o: Office) {
  await o.tools.createTask("lead", { title: "Add a price formatter", description: "Context.", goal: "Prices read the same", acceptance: ["They do"], risk: "low" });
  const { id } = o.store.tasks()[0]!;
  await o.tools.assignTask("lead", { taskId: id, workerName: "Ada" });
  o.workspace.commit(o.store.task(id)!.branch!, "Add it", ["src/price.ts"]);
  await o.tools.openPullRequest("ada", { title: "Add it", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "price.test.ts" }] });
  await o.orchestrator.whenIdle();
  return o.store.task(id)!;
}

describe("a checker who ended their turn without reporting", () => {
  it("is nudged after N minutes, then you get one card", async () => {
    const o = office(EDSGER);
    await silentCheck(o);
    await o.at(0);
    await o.at(10 * MINUTE);
    expect(o.promptsOf("edsger")).toHaveLength(2);
    await o.at(20 * MINUTE);
    await o.at(60 * MINUTE);
    expect(o.promptsOf("edsger")).toHaveLength(2);
    expect(o.store.snapshot().actionItems.map((i) => i.question)).toEqual([expect.stringContaining('Edsger seems stuck on "Add a price formatter"')]);
  });

  it("isn't nudged while Cubicle runs QA's tests", async () => {
    const o = office(QA);
    const task = await silentCheck(o);
    o.store.updateTask(task.id, { qaRun: { command: "npm test", startedAt: 0 } });
    await o.at(0);
    await o.at(10 * MINUTE);
    await o.at(20 * MINUTE);
    expect(o.promptsOf("margaret")).toHaveLength(1);
    expect(o.store.snapshot().actionItems).toEqual([]);
  });

  it.each([
    ["restarted", (o: Office) => o.orchestrator.restart("edsger"), /restarted with a fresh session/],
    ["paused and resumed", (o: Office) => (o.orchestrator.pause("edsger"), o.orchestrator.resume("edsger")), /You were paused/],
    ["stopped and started with the team", (o: Office) => (o.orchestrator.stop(), o.orchestrator.start()), /Cubicle was restarted/],
  ])("is told to finish the check when %s", async (_how, act, says) => {
    const o = office(EDSGER);
    const task = await silentCheck(o);
    act(o);
    await o.orchestrator.whenIdle();
    expect(o.promptsOf("edsger")).toHaveLength(2);
    expect(o.promptsOf("edsger")[1]).toMatch(says);
    expect(o.promptsOf("edsger")[1]).toContain(`still checking ${task.id}`);
  });

  it("is told to finish the check after Cubicle itself restarts", async () => {
    const persistence = memoryPersistence();
    const before = office(EDSGER, { persistence });
    await silentCheck(before);
    before.orchestrator.stop();
    before.store.saveNow();
    const after = office(EDSGER, { persistence, workspace: before.workspace });
    await after.orchestrator.whenIdle();
    expect(after.promptsOf("edsger")).toEqual([expect.stringContaining("still checking")]);
  });

  it.each([
    ["Cubicle starts again", (o: Office) => o.orchestrator.start()],
    ["it's resumed", (o: Office) => (o.orchestrator.start(), o.orchestrator.resume("edsger"))],
  ])("is told to finish even with news waiting that needs no answer, when %s", async (how, act) => {
    const o = office(EDSGER);
    await silentCheck(o);
    o.orchestrator.pause("edsger");
    o.orchestrator.stop();
    o.orchestrator.notify("edsger", "Cubicle", "Just so you know.", undefined, { wake: false });
    if (how === "Cubicle starts again") o.store.updateAgent("edsger", { paused: false });
    act(o);
    await o.orchestrator.whenIdle();
    expect(o.promptsOf("edsger")).toHaveLength(2);
    expect(o.promptsOf("edsger")[1]).toMatch(/Just so you know\..*still checking/s);
  });

  it("isn't told anything once the check is reported", async () => {
    const o = office(EDSGER);
    const task = await silentCheck(o);
    await o.tools.submitReview("edsger", { taskId: task.id, verdict: "approve", summary: "Fine.", findings: [], doneWell: [] });
    await o.orchestrator.whenIdle();
    o.orchestrator.restart("edsger");
    await o.orchestrator.whenIdle();
    expect(o.promptsOf("edsger")).toHaveLength(1);
  });
});
