// Your comments on a task's diff, through the real tool host, orchestrator and
// scripted runtime with the in-memory repo (no server needed): they go back to
// the builder like GitHub review comments.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import { ScriptedRuntime } from "../../src/server/runtime/scripted.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import type { Task } from "../../src/shared/types.js";
import { memoryPersistence } from "../helpers.js";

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
let ws: MemoryWorkspace;
beforeEach(() => {
  app = team();
  ws = app.ws;
});
afterEach(() => app.orchestrator.stop());

const comment = { path: "src/theme.ts", line: 3, body: "Save the choice too." };
const feedback = (to = "ada") => app.notices.filter((n) => n.to === to && n.text.startsWith("Review feedback on"));

async function assigned(title = "Add a price formatter", worker = "Ada"): Promise<Task> {
  await app.tools.createTask("lead", {
    title,
    description: "Context.",
    goal: "Prices read the same everywhere",
    acceptance: ["It switches"],
    risk: "low",
  });
  const task = app.store.tasks().find((t) => t.title === title)!;
  await app.tools.assignTask("lead", { taskId: task.id, workerName: worker });
  return app.store.task(task.id)!;
}

async function handIn(task: Task, worker = "ada"): Promise<Task> {
  ws.commit(task.branch!, task.title, ["src/theme.ts"]);
  await app.tools.openPullRequest(worker, {
    title: task.title,
    body: "Done.",
    tested: { commands: ["npm test"] },
    criteria: [{ criterion: 1, met: true, evidence: "theme.test.ts" }],
  });
  return app.store.task(task.id)!;
}

describe("commenting on a task's diff", () => {
  it("sends a task in review back to its builder, with the file, line and text", async () => {
    const task = await handIn(await assigned());
    expect(task.status).toBe("review");
    await app.tools.commentOnTask(task.id, comment);

    expect(app.store.task(task.id)).toMatchObject({ status: "in_progress", note: "Addressing your comments" });
    expect(app.store.task(task.id)!.pendingComments).toBeUndefined();
    expect(app.store.task(task.id)!.reviewSeen).toHaveLength(1);
    expect(app.store.agent("ada")).toMatchObject({ taskId: task.id, branch: task.branch });
    expect(app.orchestrator.pendingMail("ada")).toBeGreaterThan(0);
    expect(feedback()[0]!.text).toContain("- human on src/theme.ts:3:\n  Save the choice too.");
  });

  it("is answered by the scripted builder like GitHub feedback: fixed, replied to, back in review", async () => {
    const task = await handIn(await assigned());
    app.orchestrator.forget("ada"); // drop the assignment mail: the work is already handed in
    app.orchestrator.forget("lead");
    app.orchestrator.start();
    await app.tools.commentOnTask(task.id, comment);
    await app.orchestrator.whenIdle();
    expect(app.store.task(task.id)!.status).toBe("review");
    expect(ws.commits.get(task.branch!)).toContain("Add a test for the empty case");
    expect(ws.pullRequests.get(task.prUrl!)!.feedback.some((f) => f.body.includes("all tests pass"))).toBe(true);
  });

  it("waits for a busy builder, then delivers both comments in one notice, exactly once", async () => {
    const task = await handIn(await assigned());
    const other = await assigned("Add a footer");
    await app.tools.commentOnTask(task.id, comment);
    await app.tools.commentOnTask(task.id, { ...comment, line: 9, body: "And name it." });
    expect(app.store.task(task.id)).toMatchObject({ status: "review", note: "Your comments waiting for Ada" });
    expect(app.store.task(task.id)!.pendingComments).toHaveLength(2);
    expect(feedback()).toHaveLength(0);

    await handIn(other); // Ada is free now
    await app.tools.afterTurn("ada");
    await app.tools.syncPullRequests();
    await app.tools.syncPullRequests();

    expect(feedback()).toHaveLength(1);
    expect(feedback()[0]!.text).toContain("src/theme.ts:3");
    expect(feedback()[0]!.text).toContain("src/theme.ts:9");
    expect(app.store.task(task.id)!.status).toBe("in_progress");
  });

  it("delivers two comments sent at the same moment in one notice", async () => {
    const task = await handIn(await assigned());
    await Promise.all([app.tools.commentOnTask(task.id, comment), app.tools.commentOnTask(task.id, { ...comment, body: "Second." })]);
    expect(feedback()).toHaveLength(1);
    expect(feedback()[0]!.text).toContain("Second.");
  });

  it("tells a builder who already has the task right away", async () => {
    const task = await assigned();
    await app.tools.commentOnTask(task.id, comment);
    expect(feedback()).toHaveLength(1);
    expect(app.store.task(task.id)!.status).toBe("assigned");
  });

  it("holds comments while the task is in its checks", async () => {
    const task = await handIn(await assigned());
    app.store.updateTask(task.id, { status: "in_progress" });
    app.store.updateTask(task.id, { status: "checks", checks: [] });
    await app.tools.commentOnTask(task.id, comment);
    expect(feedback()).toHaveLength(0);
    app.store.updateTask(task.id, { status: "review" });
    await app.tools.syncPullRequests();
    expect(feedback()).toHaveLength(1);
  });

  it("works on a local branch with no pull request, without asking for a PR reply", async () => {
    const built = await handIn(await assigned());
    app.store.updateTask(built.id, { prUrl: null });
    await app.tools.commentOnTask(built.id, comment);
    expect(feedback()[0]!.text).toContain("There's no pull request to reply on");
  });

  it("refuses a task that's done, merged on GitHub, or unknown", async () => {
    const task = await handIn(await assigned());
    ws.merge(task.prUrl!);
    await expect(app.tools.commentOnTask(task.id, comment)).rejects.toThrow(/was merged or closed/);
    await app.tools.markDone(task.id);
    await expect(app.tools.commentOnTask(task.id, comment)).rejects.toThrow(/is done/);
    await expect(app.tools.commentOnTask("task_nope", comment)).rejects.toThrow("No task task_nope.");
  });

  it("says so when a task finishes before its waiting comments are delivered", async () => {
    const task = await handIn(await assigned());
    await assigned("Add a footer");
    await app.tools.commentOnTask(task.id, comment);
    await app.tools.markDone(task.id);
    await app.tools.syncPullRequests();
    expect(app.store.task(task.id)!.pendingComments).toBeUndefined();
    expect(app.store.snapshot().messages.at(-1)!.text).toMatch(/1 comment on "Add a price formatter" wasn't delivered/);
  });
});

describe("comments and restarts", () => {
  const initial = () => initialState("acme", 2, true);

  it("keeps comments not yet handled", () => {
    const persistence = memoryPersistence();
    const before = new Store(initial(), persistence);
    const task = before.addTask("T", "D");
    const pending = [{ id: "comment_1", path: "a.ts", line: 1, body: "Rename.", at: 1 }];
    before.updateTask(task.id, { pendingComments: pending });
    before.saveNow();
    expect(Store.load(initial(), persistence).task(task.id)!.pendingComments).toEqual(pending);
  });

  it("loads saved tasks that have no comments field", () => {
    const persistence = memoryPersistence();
    const before = new Store(initial(), persistence);
    const task = before.addTask("T", "D");
    before.saveNow();
    expect(Store.load(initial(), persistence).task(task.id)!.pendingComments).toBeUndefined();
  });
});
