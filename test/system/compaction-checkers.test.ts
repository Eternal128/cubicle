// Re-grounding for checkers and the scripted runtime's one-shot compaction.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolError, ToolHost } from "../../src/server/core/tool-host.js";
import { ScriptedRuntime } from "../../src/server/runtime/scripted.js";
import type { TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

const MARK = "Your context was compacted";

let store: Store;
let tools: ToolHost;
let orchestrator: Orchestrator;
let workspace: MemoryWorkspace;
let runtime: ScriptedRuntime;
let prompts: string[];

beforeEach(() => {
  prompts = [];
  workspace = new MemoryWorkspace();
  const checkers = { qa: { enabled: true, name: "Margaret" }, reviewer: { enabled: true, name: "Edsger" } };
  store = Store.load(initialState(workspace.repoName, 2, true, undefined, checkers), null);
  runtime = new ScriptedRuntime({ store, tools: () => tools, workspace, stepMs: 0 });
  const runTurn = runtime.runTurn.bind(runtime);
  vi.spyOn(runtime, "runTurn").mockImplementation((request: TurnRequest) => {
    if (request.agent.id === "margaret") prompts.push(request.prompt);
    return runTurn(request);
  });
  orchestrator = new Orchestrator(store, runtime, workspace, {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    reground: (agentId) => tools.reground(agentId),
  });
  tools = new ToolHost(store, workspace, (...args) => orchestrator.notify(...args));
});
afterEach(() => {
  orchestrator.stop();
  vi.restoreAllMocks();
});

async function toQa() {
  await tools.createTask("lead", { title: "Add a thing", description: "Ctx.", goal: "G", acceptance: ["It works"], risk: "low" });
  const task = store.tasks()[0]!;
  await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
  const branch = store.task(task.id)!.branch!;
  workspace.commit(branch, "Add it", ["src/a.ts"]);
  await tools.openPullRequest("ada", { title: "Add a thing", body: "b", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "a.test.ts" }] });
  vi.spyOn(tools, "reportTests").mockRejectedValue(new ToolError("Not yet."));
  for (const a of store.agents()) if (a.id !== "margaret") orchestrator.pause(a.id);
  return task.id;
}

async function turn(news = "ping") {
  const before = prompts.length;
  orchestrator.notify("margaret", "human", news);
  await orchestrator.whenIdle();
  expect(prompts).toHaveLength(before + 1);
  return prompts[before]!;
}

describe("checker re-grounding", () => {
  it("re-sends QA's check once, and the scripted compaction does not repeat on its own", async () => {
    const id = await toQa();
    runtime.compactNext("margaret", 2);
    orchestrator.start();
    await orchestrator.whenIdle();
    const first = prompts.length;
    expect(first).toBe(1);

    const next = await turn();
    expect(next.split(MARK)).toHaveLength(2);
    expect(next).toContain(id);
    expect(next).toContain("1. It works");
    expect(await turn()).not.toContain(MARK);
  });

  it("does not re-send a check QA no longer holds", async () => {
    await toQa();
    runtime.compactNext("margaret");
    orchestrator.start();
    await orchestrator.whenIdle();
    store.updateAgent("margaret", { taskId: null });
    expect(await turn()).not.toContain(MARK);
  });
});
