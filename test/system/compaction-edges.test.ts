// Edges of re-grounding after a compaction: order, repeats, quiet news,
// failures and agents without a task.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolError, ToolHost } from "../../src/server/core/tool-host.js";
import { ScriptedRuntime } from "../../src/server/runtime/scripted.js";
import { StreamParser } from "../../src/server/runtime/stream-parser.js";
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
  // The builder can't hand its task on, so it still holds it at its next turn.
  vi.spyOn(tools, "openPullRequest").mockRejectedValue(new ToolError("Not yet."));
});
afterEach(() => {
  orchestrator.stop();
  vi.restoreAllMocks();
});

async function assign() {
  await tools.createTask("lead", { title: "Add a price formatter", description: "Context.", goal: "Same prices", acceptance: ["It switches"], risk: "low" });
  const task = store.tasks()[0]!;
  await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
}

/** Only Ada takes turns. Her first one runs, compacted if asked. */
async function firstTurn(compacted = true) {
  for (const agent of store.agents()) if (agent.id !== "ada") orchestrator.pause(agent.id);
  if (compacted) runtime.compactNext("ada");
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

describe("re-grounding edges", () => {
  it("adds nothing when there was no compaction", async () => {
    await assign();
    await firstTurn(false);
    expect(await turn()).not.toContain(MARK);
  });

  it("re-sends again when the re-grounded turn is itself compacted", async () => {
    await assign();
    await firstTurn();
    runtime.compactNext("ada");
    expect(await turn()).toContain(MARK);
    expect(await turn()).toContain(MARK);
    expect(await turn()).not.toContain(MARK);
  });

  it("waits for a real turn: quiet news starts none, and the task goes with the next one", async () => {
    await assign();
    await firstTurn();
    orchestrator.notify("ada", "Cubicle", "quiet news", undefined, { wake: false });
    await orchestrator.whenIdle();
    expect(prompts).toHaveLength(1);

    const next = await turn();
    expect(next).toContain(MARK);
    expect(next).toContain("quiet news");
  });

  it("keeps the turn's mail when re-sending fails, and tries again next turn", async () => {
    await assign();
    await firstTurn();
    vi.spyOn(tools, "reground").mockRejectedValueOnce(new Error("disk gone"));

    const failed = await turn("first");
    expect(failed).toContain("first");
    expect(failed).not.toContain(MARK);
    expect(await turn("second")).toContain(MARK);
  });

  it("gives up after a second failure, so a lasting one isn't logged on every turn", async () => {
    await assign();
    await firstTurn();
    vi.spyOn(tools, "reground").mockRejectedValue(new Error("branch gone"));
    await turn();
    await turn();
    expect(await turn()).not.toContain(MARK);
    expect(store.snapshot().log.filter((l) => l.text.includes("Couldn't re-send the task"))).toHaveLength(2);
  });

  it("tells a restarted agent only that it was restarted, not that it was compacted", async () => {
    await assign();
    await firstTurn();
    const before = prompts.length;
    orchestrator.restart("ada");
    await orchestrator.whenIdle();
    const prompt = prompts.slice(before).join("\n");
    expect(prompt).toContain("You were restarted with a fresh session");
    expect(prompt).not.toContain(MARK);
  });

  it("adds nothing for a worker compacted while holding no task, even once it gets one", async () => {
    for (const agent of store.agents()) if (agent.id !== "ada") orchestrator.pause(agent.id);
    orchestrator.notify("ada", "human", "hello");
    runtime.compactNext("ada");
    orchestrator.start();
    await orchestrator.whenIdle();

    orchestrator.pause("ada");
    await assign();
    orchestrator.resume("ada");
    await orchestrator.whenIdle();
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).not.toContain(MARK);
  });
});

describe("compaction lines", () => {
  it("needs no session id or metadata", () => {
    expect(new StreamParser().feed(JSON.stringify({ type: "system", subtype: "compact_boundary" }))).toEqual([{ type: "compaction" }]);
  });

  it("ignores other system lines", () => {
    expect(new StreamParser().feed(JSON.stringify({ type: "system", subtype: "status", session_id: "s" }))).toEqual([]);
  });
});
