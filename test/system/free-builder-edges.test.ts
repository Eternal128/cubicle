// Edge cases for freeing a builder whose task passed every check.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
beforeEach(async () => {
  app = await demoApp({ checkers: ["qa"] });
  ws = app.workspace as MemoryWorkspace;
});
afterEach(() => app.close());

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

/** Ada's task passed QA, CI then failed outside the code and the send-back reached her. */
async function sentBackAfterChecks(title: string) {
  const first = await newTask(title);
  await app.tools.assignTask("lead", { taskId: first.id, workerName: "Ada" });
  ws.commit(app.store.task(first.id)!.branch!, title, ["src/a.ts"]);
  await app.tools.openPullRequest("ada", handoff(title));
  await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
  await app.tools.whenTestsDone();
  ws.setHealth(app.store.task(first.id)!.prUrl!, { checks: "failing", failing: ["vercel"] });
  await app.tools.syncPullRequests();
  expect(app.store.task(first.id)!.status).toBe("in_progress");
  readsHerMail();
  return app.store.task(first.id)!;
}

describe("assign_task and a builder on a send-back", () => {
  it("keeps the builder busy when the task has no checks list", async () => {
    const first = await sentBackAfterChecks("Add theme switch");
    app.store.updateTask(first.id, { checks: undefined });
    const second = await newTask("Add cart badge");
    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(
      `Ada is busy with ${first.id} ("Add theme switch")`,
    );
    expect(app.store.task(first.id)!.status).toBe("in_progress");
    expect(app.store.agent("ada")!.taskId).toBe(first.id);
  });

  it("keeps the builder busy while a check is still pending", async () => {
    const first = await sentBackAfterChecks("Add theme switch");
    const checks = app.store.task(first.id)!.checks!;
    app.store.updateTask(first.id, { checks: checks.map((c, i) => (i === checks.length - 1 ? { ...c, status: "pending" as const } : c)) });
    const second = await newTask("Add cart badge");
    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(/Ada is busy with /);
    expect(app.store.agent("ada")!.taskId).toBe(first.id);
  });

  it("does not hand the send-back to Ada while she is on the new task", async () => {
    const first = await sentBackAfterChecks("Add theme switch");
    const second = await newTask("Add cart badge");
    await app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" });
    await app.tools.syncPullRequests();
    await app.tools.syncPullRequests();
    expect(app.store.agent("ada")!.taskId).toBe(second.id);
    expect(app.store.task(first.id)!.status).toBe("review");
  });
});
