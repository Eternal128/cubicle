// A builder gets one task at a time, even when two hand-overs overlap. Setting
// up a desk takes a while, and the tests hold that step open to overlap them.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
beforeEach(async () => {
  app = await demoApp({ checkers: [] });
  ws = app.workspace as MemoryWorkspace;
});
afterEach(() => app.close());

async function newTask(title: string) {
  await app.tools.createTask("lead", { title, description: "Context.", goal: "It works", acceptance: ["It works"], risk: "low" });
  return app.store.tasks().find((t) => t.title === title)!;
}

/** A task Ada built, now in review with an open PR. */
async function inReview(title: string) {
  const { id } = await newTask(title);
  await app.tools.assignTask("lead", { taskId: id, workerName: "Ada" });
  ws.commit(app.store.task(id)!.branch!, title, ["src/a.ts"]);
  await app.tools.openPullRequest("ada", { title, body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "a.test.ts" }] });
  return app.store.task(id)!;
}

/** Holds the next desk set-up open until `release`. */
function holdNextDesk() {
  const real = ws.createDesk.bind(ws);
  let release = () => {};
  const open = new Promise<void>((resolve) => (release = resolve));
  let begin = () => {};
  const started = new Promise<void>((resolve) => (begin = resolve));
  ws.createDesk = async (...args) => {
    ws.createDesk = real;
    begin();
    await open;
    return real(...args);
  };
  return { started, release };
}

/** Every task somebody should be building has exactly that builder on it. */
function expectNobodyStranded() {
  for (const task of app.store.tasks().filter((t) => t.status === "assigned" || t.status === "in_progress")) {
    expect(app.store.agent(task.assigneeId!)!.taskId).toBe(task.id);
  }
}

describe("two hand-overs to one builder", () => {
  it("refuses an assignment while a send-back is setting up their desk", async () => {
    const first = await inReview("Add theme switch");
    const second = await newTask("Add cart badge");
    const desk = holdNextDesk();
    const comment = app.tools.commentOnTask(first.id, { path: "src/a.ts", line: 1, body: "Rename this." });
    await desk.started;
    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(`Ada is being given ${first.id} right now`);
    desk.release();
    await comment;
    expect(app.store.agent("ada")!.taskId).toBe(first.id);
    expect(app.store.task(second.id)!.status).toBe("spec_ready");
    expectNobodyStranded();
  });

  it("keeps a send-back waiting while an assignment is setting up their desk", async () => {
    const first = await inReview("Add theme switch");
    const second = await newTask("Add cart badge");
    const desk = holdNextDesk();
    const assigned = app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" });
    await desk.started;
    await app.tools.commentOnTask(first.id, { path: "src/a.ts", line: 1, body: "Rename this." });
    desk.release();
    await assigned;
    expect(app.store.agent("ada")!.taskId).toBe(second.id);
    expect(app.store.task(first.id)).toMatchObject({ status: "review", note: "Your comments waiting for Ada", pendingComments: [{ body: "Rename this." }] });
    expectNobodyStranded();
  });

  it("gives one of two tasks assigned at the same moment", async () => {
    const [a, b] = [await newTask("Add theme switch"), await newTask("Add cart badge")];
    const results = await Promise.allSettled([a, b].map((t) => app.tools.assignTask("lead", { taskId: t.id, workerName: "Ada" })));
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expectNobodyStranded();
  });

  it("gives one task to one of two builders", async () => {
    const task = await newTask("Add theme switch");
    const results = await Promise.allSettled(["Ada", "Linus"].map((workerName) => app.tools.assignTask("lead", { taskId: task.id, workerName })));
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect(app.store.agent("linus")!.taskId).toBeNull();
  });
});

describe("a send-back that can't go through", () => {
  it("is dropped when the task is marked done while the desk is set up", async () => {
    const task = await inReview("Add theme switch");
    ws.setHealth(task.prUrl!, { checks: "failing", failing: ["build"] });
    const desk = holdNextDesk();
    const sync = app.tools.syncPullRequests();
    await desk.started;
    await app.tools.markDone(task.id);
    desk.release();
    await expect(sync).resolves.toBeUndefined();
    expect(app.store.task(task.id)!.status).toBe("done");
    expect(app.store.agent("ada")!.taskId).toBeNull();
  });

  it("is tried again at the next check when the desk couldn't be set up", async () => {
    const task = await inReview("Add theme switch");
    ws.setHealth(task.prUrl!, { checks: "failing", failing: ["build"] });
    ws.failCreateDesk = 1;
    await app.tools.syncPullRequests();
    expect(app.store.task(task.id)!.status).toBe("review");
    await app.tools.syncPullRequests();
    expect(app.store.task(task.id)).toMatchObject({ status: "in_progress", sentBack: "Failing CI" });
  });
});
