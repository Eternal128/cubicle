// When a send-back may wait in review while its builder takes new work: only
// failing CI, and only when nothing else is still on its way to them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
beforeEach(async () => {
  app = await demoApp({ checkers: ["qa"] });
  ws = app.workspace as MemoryWorkspace;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await app.close();
});

const spec = { description: "Context.", goal: "Theme switch", acceptance: ["It switches", "It remembers"], risk: "low" as const };
const handoff = (title: string) => ({
  title,
  body: "Adds it.",
  tested: { commands: ["npm test"] },
  criteria: [
    { criterion: 1, met: true, evidence: "Header.tsx" },
    { criterion: 2, met: true, evidence: "theme.test.ts" },
  ],
});

/** Stands in for Ada's turn on the send-back: it takes the notice from her inbox. */
const readsHerMail = () => app.orchestrator.forget("ada");

async function newTask(title: string) {
  await app.tools.createTask("lead", { ...spec, title });
  return app.store.tasks().find((t) => t.title === title)!;
}

/** Ada builds a task and it passes QA: it's in review. */
async function passedChecks(title: string) {
  const task = await newTask(title);
  await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
  ws.commit(app.store.task(task.id)!.branch!, title, ["src/a.ts"]);
  await app.tools.openPullRequest("ada", handoff(title));
  await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
  await app.tools.whenTestsDone();
  return app.store.task(task.id)!;
}

/** As above, then CI fails and the send-back reaches her. */
async function failingCi(title: string) {
  const task = await passedChecks(title);
  ws.setHealth(task.prUrl!, { checks: "failing", failing: ["vercel"] });
  await app.tools.syncPullRequests();
  expect(app.store.task(task.id)).toMatchObject({ status: "in_progress", sentBack: "Failing CI" });
  return app.store.task(task.id)!;
}

async function refused(first: { id: string }, message: RegExp | string) {
  const second = await newTask("Add cart badge");
  await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(message);
  expect(app.store.task(first.id)!.status).toBe("in_progress");
  expect(app.store.agent("ada")!.taskId).toBe(first.id);
  expect(app.store.task(second.id)!.status).toBe("spec_ready");
}

describe("send-backs that can't wait for their builder", () => {
  it("keeps her busy on your comments: they were handed over, so parking would drop them", async () => {
    const first = await passedChecks("Add theme switch");
    await app.tools.commentOnTask(first.id, { path: "src/a.ts", line: 3, body: "Save the choice too." });
    expect(app.store.task(first.id)).toMatchObject({ status: "in_progress", sentBack: "Your comments" });
    readsHerMail();
    await refused(first, `Ada is busy with ${first.id} ("Add theme switch")`);
  });

  it("keeps her busy on merge conflicts: the base branch is already merged into her desk", async () => {
    const first = await passedChecks("Add theme switch");
    ws.setHealth(first.prUrl!, { conflicts: true });
    await app.tools.syncPullRequests();
    expect(app.store.task(first.id)).toMatchObject({ status: "in_progress", sentBack: "Merge conflicts" });
    readsHerMail();
    await refused(first, `Ada is busy with ${first.id} ("Add theme switch")`);
    expect(ws.desks.get("Ada")!.branch).toBe(first.branch);
  });
});

describe("a failing-CI send-back with something still on its way to her", () => {
  it("waits while the send-back's notice is still in her inbox", async () => {
    const first = await failingCi("Add theme switch");
    expect(app.orchestrator.pendingMail("ada")).toBeGreaterThan(0);
    await refused(first, `Ada has messages waiting about ${first.id}. Try again once they've dealt with it.`);
  });

  it("waits while she has a question open with you", async () => {
    const first = await failingCi("Add theme switch");
    readsHerMail();
    app.tools.askHuman("ada", { question: "Is Vercel down for you too?" });
    await refused(first, `Ada has a question open with the human about ${first.id}.`);
  });

  it("waits while she's waiting out a rate limit", async () => {
    const first = await failingCi("Add theme switch");
    readsHerMail();
    app.store.updateAgent("ada", { rateLimitedUntil: Date.now() + 60_000 });
    await refused(first, `Ada is waiting out a rate limit, with work queued about ${first.id}.`);
  });

  it("waits while her turn is still running, whatever her status says", async () => {
    const first = await failingCi("Add theme switch");
    readsHerMail();
    vi.spyOn(app.orchestrator, "isBusy").mockImplementation((id) => id === "ada");
    await refused(first, /Ada is in the middle of a turn on .*Try again after it ends/);
  });
});

describe("a send-back that changes while her desk is being set up", () => {
  it("keeps her on it, with her desk back on its branch", async () => {
    const first = await failingCi("Add theme switch");
    readsHerMail();
    const second = await newTask("Add cart badge");
    const createDesk = ws.createDesk.bind(ws);
    vi.spyOn(ws, "createDesk").mockImplementation(async (worker, branch, from) => {
      // The health check sends it back again, for conflicts, while the new desk is made.
      if (branch !== first.branch) app.store.updateTask(first.id, { sentBack: "Merge conflicts", note: "Fixing merge conflicts" });
      return createDesk(worker, branch, from);
    });

    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(
      `${first.id} was sent back to Ada again (Merge conflicts) while their desk was being set up, so they stay on it.`,
    );
    expect(app.store.task(first.id)).toMatchObject({ status: "in_progress", note: "Fixing merge conflicts" });
    expect(app.store.agent("ada")!.taskId).toBe(first.id);
    expect(ws.desks.get("Ada")!.branch).toBe(first.branch);
    expect(app.store.task(second.id)!.status).toBe("spec_ready");
  });

  it("still parks a failing-CI send-back that stayed the same", async () => {
    const first = await failingCi("Add theme switch");
    readsHerMail();
    const second = await newTask("Add cart badge");
    await app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" });
    expect(app.store.task(first.id)).toMatchObject({ status: "review", note: "Failing CI waiting for Ada" });
    expect(app.store.agent("ada")!.taskId).toBe(second.id);
  });
});
