// Spec edge cases for re-grounding: two compactions in one turn, and a task that changes before the next turn.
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
let runtime: ScriptedRuntime;
let prompts: string[];

beforeEach(() => {
  prompts = [];
  const workspace = new MemoryWorkspace();
  store = Store.load(initialState(workspace.repoName, 2, true), null);
  runtime = new ScriptedRuntime({ store, tools: () => tools, workspace, stepMs: 0 });
  const runTurn = runtime.runTurn.bind(runtime);
  vi.spyOn(runtime, "runTurn").mockImplementation((request: TurnRequest) => {
    prompts.push(request.prompt);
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
  vi.spyOn(tools, "openPullRequest").mockRejectedValue(new ToolError("Not yet."));
});
afterEach(() => {
  orchestrator.stop();
  vi.restoreAllMocks();
});

async function assign(title: string) {
  await tools.createTask("lead", { title, description: "Context.", goal: "Goal", acceptance: ["It works"], risk: "low" });
  const task = store.tasks().find((t) => t.title === title)!;
  await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
  return task;
}

async function firstTurn(compactions: number) {
  for (const agent of store.agents()) if (agent.id !== "ada") orchestrator.pause(agent.id);
  runtime.compactNext("ada", compactions);
  orchestrator.start();
  await orchestrator.whenIdle();
}

async function turn(news = "ping") {
  const before = prompts.length;
  orchestrator.notify("ada", "human", news);
  await orchestrator.whenIdle();
  expect(prompts).toHaveLength(before + 1);
  return prompts[before]!;
}

describe("re-grounding spec edges", () => {
  it("adds the text once when a turn is compacted twice", async () => {
    await assign("Alpha feature");
    await firstTurn(2);
    const next = await turn();
    expect(next.split(MARK)).toHaveLength(2);
    expect(await turn()).not.toContain(MARK);
  });

  it("does not re-send the old task when the agent holds another by its next turn", async () => {
    await assign("Alpha feature");
    await firstTurn(1);
    orchestrator.pause("ada");
    const second = await tools.createTask("lead", { title: "Beta feature", description: "Other.", goal: "Goal", acceptance: ["It works"], risk: "low" });
    expect(second).toBeDefined();
    const beta = store.tasks().find((t) => t.title === "Beta feature")!;
    store.updateAgent("ada", { taskId: beta.id, branch: "feat/beta" });
    orchestrator.resume("ada");
    const next = await turn();
    expect(next).not.toContain(MARK);
    expect(next).not.toContain("Alpha feature");
  });
});
