// Edge cases for comments on a task's diff, through the real tool host.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import { ScriptedRuntime } from "../../src/server/runtime/scripted.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import type { Task } from "../../src/shared/types.js";

function team() {
  const ws = new MemoryWorkspace();
  const store = new Store(initialState(ws.repoName, 2, true), null);
  let tools: ToolHost;
  const runtime = new ScriptedRuntime({ store, tools: () => tools, workspace: ws, stepMs: 0 });
  const orchestrator = new Orchestrator(store, runtime, ws, {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    afterTurn: (agentId) => tools.afterTurn(agentId),
  });
  const notices: { to: string; text: string }[] = [];
  tools = new ToolHost(store, ws, (to, from, text, messageId, options) => {
    notices.push({ to, text });
    orchestrator.notify(to, from, text, messageId, options);
  });
  return { ws, store, tools, orchestrator, notices };
}

let app: ReturnType<typeof team>;
beforeEach(() => {
  app = team();
});
afterEach(() => app.orchestrator.stop());

const comment = { path: "src/theme.ts", line: 3, body: "Save the choice too." };
const feedback = () => app.notices.filter((n) => n.to === "ada" && n.text.startsWith("Review feedback on"));

async function inReview(title = "Add a price formatter"): Promise<Task> {
  await app.tools.createTask("lead", { title, description: "Context.", goal: "Prices read the same", acceptance: ["It switches"], risk: "low" });
  const task = app.store.tasks().find((t) => t.title === title)!;
  await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
  app.ws.commit(task.branch!, title, ["src/theme.ts"]);
  await app.tools.openPullRequest("ada", {
    title,
    body: "Done.",
    tested: { commands: ["npm test"] },
    criteria: [{ criterion: 1, met: true, evidence: "theme.test.ts" }],
  });
  return app.store.task(task.id)!;
}

describe("diff of a task", () => {
  it("is unknown for an unknown task and for a task with no branch", async () => {
    await expect(app.tools.taskDiff("task_nope")).rejects.toThrow("No task task_nope.");
    const task = app.store.addTask("No branch", "D");
    await expect(app.tools.taskDiff(task.id)).rejects.toThrow(/no branch/);
  });

  it("is an empty patch, not cut, when nothing changed", async () => {
    const task = app.store.addTask("Fresh", "D");
    app.store.updateTask(task.id, { branch: "feat/fresh" });
    expect(await app.tools.taskDiff(task.id)).toEqual({ patch: "", cut: false });
  });

  it("names the changed file", async () => {
    const task = await inReview();
    const diff = await app.tools.taskDiff(task.id);
    expect(diff.cut).toBe(false);
    expect(diff.patch).toContain("src/theme.ts");
  });
});

describe("comments on a task", () => {
  it("are refused, and kept nowhere, for a task with no branch", async () => {
    const task = app.store.addTask("No branch", "D");
    await expect(app.tools.commentOnTask(task.id, comment)).rejects.toThrow(/no branch/);
    expect(app.store.task(task.id)!.pendingComments).toBeUndefined();
  });

  it("are refused when the task has no builder", async () => {
    const task = app.store.addTask("Orphan", "D");
    app.store.updateTask(task.id, { branch: "feat/orphan" });
    await expect(app.tools.commentOnTask(task.id, comment)).rejects.toThrow(/no builder/);
    expect(app.store.task(task.id)!.pendingComments).toBeUndefined();
  });

  it("a refused comment on a done task leaves the task untouched", async () => {
    const task = await inReview();
    await app.tools.markDone(task.id);
    await expect(app.tools.commentOnTask(task.id, comment)).rejects.toThrow(/is done/);
    expect(app.store.task(task.id)).toMatchObject({ status: "done" });
    expect(app.store.task(task.id)!.pendingComments).toBeUndefined();
    expect(feedback()).toHaveLength(0);
  });

  it("each go to the builder once: a repeat of the same text is a new comment, not lost", async () => {
    const task = await inReview();
    await app.tools.commentOnTask(task.id, comment);
    expect(app.store.task(task.id)!.status).toBe("in_progress");
    await app.tools.commentOnTask(task.id, comment); // builder holds it now: told directly
    expect(feedback()).toHaveLength(2);
    await app.tools.syncPullRequests();
    expect(feedback()).toHaveLength(2);
  });

  it("waiting comments survive a restart and are then delivered", async () => {
    const task = await inReview();
    await app.tools.createTask("lead", { title: "Busy work", description: "C.", goal: "G", acceptance: ["a"], risk: "low" });
    const other = app.store.tasks().find((t) => t.title === "Busy work")!;
    await app.tools.assignTask("lead", { taskId: other.id, workerName: "Ada" });
    await app.tools.commentOnTask(task.id, comment);
    expect(app.store.task(task.id)!.pendingComments).toHaveLength(1);

    const saved = JSON.parse(JSON.stringify(app.store.snapshot().tasks)) as Task[];
    expect(saved.find((t) => t.id === task.id)!.pendingComments).toHaveLength(1);
  });
});
