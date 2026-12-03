// A builder whose task passed every check is free for new work, even when a CI
// send-back (often from outside the code) put the task back in their hands.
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

/** Ada builds a task, QA passes it, then CI fails outside the code and the send-back reaches her. */
async function sentBackAfterChecks() {
  const first = await newTask("Add theme switch");
  await app.tools.assignTask("lead", { taskId: first.id, workerName: "Ada" });
  ws.commit(app.store.task(first.id)!.branch!, "Add theme switch", ["src/theme.ts"]);
  await app.tools.openPullRequest("ada", handoff(first.title));
  await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
  await app.tools.whenTestsDone();
  ws.setHealth(app.store.task(first.id)!.prUrl!, { checks: "failing", failing: ["vercel"] });
  await app.tools.syncPullRequests();
  expect(app.store.task(first.id)).toMatchObject({ status: "in_progress", note: "Fixing CI: vercel" });
  expect(app.store.agent("ada")!.taskId).toBe(first.id);
  readsHerMail();
  return app.store.task(first.id)!;
}

describe("a builder whose task passed every check", () => {
  it("is free for new work; the send-back waits, then reaches her after the new PR", async () => {
    const first = await sentBackAfterChecks();
    ws.dirty.set("Ada", ["src/half-done.ts"]);
    const second = await newTask("Add cart badge");

    await app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" });
    expect(app.store.task(first.id)).toMatchObject({ status: "review", note: "Failing CI waiting for Ada" });
    expect(app.store.task(first.id)!.pr).toBeUndefined();
    expect(app.store.agent("ada")!.taskId).toBe(second.id);
    const told = app.store.snapshot().messages.filter((m) => m.to === "human").map((m) => m.text);
    expect(told).toContain(`Ada left 1 uncommitted files on ${first.branch}. Cubicle saved them before clearing the desk.`);

    await app.tools.syncPullRequests(); // she's busy: it keeps waiting
    expect(app.store.task(first.id)).toMatchObject({ status: "review", note: "Failing CI waiting for Ada" });
    expect(app.store.agent("ada")!.taskId).toBe(second.id);

    ws.commit(app.store.task(second.id)!.branch!, "Add badge", ["src/badge.ts"]);
    await app.tools.openPullRequest("ada", handoff(second.title));
    await app.tools.syncPullRequests();
    expect(app.store.task(first.id)).toMatchObject({ status: "in_progress", note: "Fixing CI: vercel" });
    expect(app.store.agent("ada")!.taskId).toBe(first.id);
  });

  it("refuses a builder who is in the middle of a turn on the send-back", async () => {
    const first = await sentBackAfterChecks();
    app.store.updateAgent("ada", { status: "working" });
    const second = await newTask("Add cart badge");
    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(
      /Ada is in the middle of a turn on .*Try again after it ends/,
    );
    expect(app.store.task(first.id)!.status).toBe("in_progress");
  });

  it("keeps a builder busy while the checks haven't all passed", async () => {
    const first = await newTask("Add theme switch");
    await app.tools.assignTask("lead", { taskId: first.id, workerName: "Ada" });
    ws.commit(app.store.task(first.id)!.branch!, "Add theme switch", ["src/theme.ts"]);
    await app.tools.openPullRequest("ada", handoff(first.title));
    ws.nextRuns.set("Margaret", { exitCode: 1, output: "x" });
    await app.tools.reportTests("margaret", { result: "fail", notes: "x", failures: [{ test: "t", reason: "r" }] });
    await app.tools.whenTestsDone();
    const second = await newTask("Add cart badge");
    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(
      `Ada is busy with ${first.id} ("Add theme switch")`,
    );
  });
});
