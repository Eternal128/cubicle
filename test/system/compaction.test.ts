// An agent whose context was compacted gets its task, spec and rules again with
// its next turn, once. The scripted runtime emits the compaction; the tools that
// would hand the task on are refused, so the agent still holds it next turn.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolError, ToolHost } from "../../src/server/core/tool-host.js";
import { ScriptedRuntime } from "../../src/server/runtime/scripted.js";
import type { TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

const MARK = "Your context was compacted";
const RULE = "Never commit to main directly.";

// Wired by hand, as the browser demo is: no HTTP server is needed to run turns.
let app: { store: Store; tools: ToolHost; orchestrator: Orchestrator; workspace: MemoryWorkspace };
let runtime: ScriptedRuntime;
let turns: { agentId: string; prompt: string }[];

beforeEach(() => {
  turns = [];
  const workspace = new MemoryWorkspace();
  workspace.files.set("AGENTS.md", `## Rules\n- ${RULE}`);
  const checkers = { qa: { enabled: true, name: "Margaret" }, reviewer: { enabled: true, name: "Edsger" } };
  const store = Store.load(initialState(workspace.repoName, 2, true, undefined, checkers), null);
  runtime = new ScriptedRuntime({ store, tools: () => tools, workspace, stepMs: 0 });
  const runTurn = runtime.runTurn.bind(runtime);
  vi.spyOn(runtime, "runTurn").mockImplementation((request: TurnRequest) => {
    turns.push({ agentId: request.agent.id, prompt: request.prompt });
    return runTurn(request);
  });
  const orchestrator: Orchestrator = new Orchestrator(store, runtime, workspace, {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    reground: (agentId) => tools.reground(agentId),
  });
  const tools: ToolHost = new ToolHost(store, workspace, (...args) => orchestrator.notify(...args));
  app = { store, tools, orchestrator, workspace };
});
afterEach(() => {
  app.orchestrator.stop();
  vi.restoreAllMocks();
});

const spec = { description: "Context.", goal: "Prices read the same everywhere", acceptance: ["It switches"], risk: "low" as const, rules: [RULE] };

async function assigned(title = "Add a price formatter", worker = "Ada") {
  await app.tools.createTask("lead", { ...spec, title });
  const task = app.store.tasks().find((t) => t.title === title)!;
  await app.tools.assignTask("lead", { taskId: task.id, workerName: worker });
  return app.store.task(task.id)!;
}

/** Keeps the other agents out of the way, so only `agentId` takes turns. */
function only(agentId: string) {
  for (const agent of app.store.agents()) if (agent.id !== agentId) app.orchestrator.pause(agent.id);
}

/** Runs one more turn of the agent and returns its prompt. */
async function turn(agentId: string, news = "ping") {
  const before = turns.length;
  app.orchestrator.notify(agentId, "human", news);
  await app.orchestrator.whenIdle();
  expect(turns.length).toBe(before + 1);
  return turns[before]!.prompt;
}

/** Starts the team: the agent's waiting mail runs as a turn in which its context is compacted `times` times. */
async function compactedTurn(agentId: string, times = 1) {
  runtime.compactNext(agentId, times);
  app.orchestrator.start();
  await app.orchestrator.whenIdle();
  expect(turns).toHaveLength(1); // compaction alone starts nothing
}

/** The builder can't hand its task on, so it still holds it at its next turn. */
const refusePullRequests = () => vi.spyOn(app.tools, "openPullRequest").mockRejectedValue(new ToolError("Not yet."));

describe("after a compaction", () => {
  it("gives a builder its task, spec and quoted rules with the next turn, once", async () => {
    const task = await assigned();
    refusePullRequests();
    only("ada");
    await compactedTurn("ada", 2);

    const next = await turn("ada");
    expect(next.split(MARK)).toHaveLength(2); // once, though compacted twice
    expect(next).toContain(`task ${task.id}: "Add a price formatter"`);
    expect(next).toContain("Goal: Prices read the same everywhere");
    expect(next).toContain("1. It switches");
    expect(next).toContain(`Repo rules that apply:\n- ${RULE}`);
    expect(next).toContain("ping");

    expect(await turn("ada")).not.toContain(MARK);
  });

  it.each([
    ["freed", () => null],
    ["moved to another task", async () => (await assigned("Add a footer", "Linus")).id],
  ])("does not re-send the old task to an agent since %s", async (_, newTaskId) => {
    await assigned();
    refusePullRequests();
    only("ada");
    await compactedTurn("ada");
    app.store.updateAgent("ada", { taskId: await newTaskId() });

    const next = await turn("ada");
    expect(next).not.toContain(MARK);
    expect(next).not.toContain("Add a price formatter");
  });

  it("adds nothing for the lead, who holds no task", async () => {
    only("lead");
    app.orchestrator.notify("lead", "human", "hello");
    await compactedTurn("lead");
    expect(await turn("lead")).not.toContain(MARK);
  });

  it.each([
    ["margaret", /Test task_\w+: "Add a price formatter"/],
    ["edsger", /Review task_\w+: "Add a price formatter"/],
  ])("gives %s, compacted during a check, that check's task and spec again", async (checkerId, heading) => {
    const task = await assigned();
    app.workspace.commit(task.branch!, "Add it", ["src/theme.ts"]);
    await app.tools.openPullRequest("ada", {
      title: task.title,
      body: "Adds it.",
      tested: { commands: ["npm test"] },
      criteria: [{ criterion: 1, met: true, evidence: "theme.test.ts" }],
    });
    if (checkerId === "edsger") await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    vi.spyOn(app.tools, "reportTests").mockRejectedValue(new ToolError("Not yet."));
    vi.spyOn(app.tools, "submitReview").mockRejectedValue(new ToolError("Not yet."));
    only(checkerId);
    await compactedTurn(checkerId);

    const next = await turn(checkerId);
    expect(next).toContain(MARK);
    expect(next).toMatch(heading);
    expect(next).toContain("1. It switches");
    expect(next).toContain(`- ${RULE}`);
  });
});
