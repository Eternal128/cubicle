// Edge cases for freeing a builder whose task passed every check.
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
  vi.useRealTimers();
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
  ws.setHealth(app.store.task(first.id)!.prUrl!, { checks: "failing", failing: ["vercel"] });
  await app.tools.syncPullRequests();
  expect(app.store.task(first.id)!.status).toBe("in_progress");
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

describe("a send-back that comes from a person's review", () => {
  it("keeps the builder busy, so the review comments are not lost", async () => {
    const first = await newTask("Add theme switch");
    await app.tools.assignTask("lead", { taskId: first.id, workerName: "Ada" });
    ws.commit(app.store.task(first.id)!.branch!, "theme", ["src/a.ts"]);
    await app.tools.openPullRequest("ada", handoff("Add theme switch"));
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    ws.addFeedback(app.store.task(first.id)!.prUrl!, { author: "sam", bot: false, kind: "comment", body: "Please rename this." });
    await app.tools.syncPullRequests();
    expect(app.store.task(first.id)).toMatchObject({ status: "in_progress", note: "Addressing review feedback from sam" });

    const second = await newTask("Add cart badge");
    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(
      `Ada is busy with ${first.id} ("Add theme switch")`,
    );
    expect(app.store.task(first.id)!.status).toBe("in_progress");
    expect(app.store.agent("ada")!.taskId).toBe(first.id);
  });
});

describe("a task moved back to assigned", () => {
  it("keeps its builder busy: nothing was sent back to them", async () => {
    const first = await sentBackAfterChecks("Add theme switch");
    app.store.updateTask(first.id, { status: "assigned" });
    const second = await newTask("Add cart badge");
    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(/Ada is busy with /);
    expect(app.store.task(first.id)!.status).toBe("assigned");
  });
});

describe("two send-backs queued for one builder", () => {
  it("hands them over one at a time, the older send-back first", async () => {
    // "Add theme switch" is created second but sent back first. Only the date is faked, one minute per step.
    vi.useFakeTimers({ toFake: ["Date"] });
    const minute = () => vi.setSystemTime(Date.now() + 60_000);
    const newer = await newTask("Add cart badge");
    const older = await newTask("Add theme switch");

    minute();
    await app.tools.assignTask("lead", { taskId: older.id, workerName: "Ada" });
    ws.commit(app.store.task(older.id)!.branch!, "theme", ["src/a.ts"]);
    await app.tools.openPullRequest("ada", handoff("Add theme switch"));
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    ws.setHealth(app.store.task(older.id)!.prUrl!, { checks: "failing", failing: ["vercel"] });
    await app.tools.syncPullRequests();
    expect(app.store.task(older.id)!.status).toBe("in_progress");

    // The lead moves Ada on, so that send-back waits. The new task then fails CI too.
    minute();
    await app.tools.assignTask("lead", { taskId: newer.id, workerName: "Ada" });
    ws.commit(app.store.task(newer.id)!.branch!, "cart", ["src/b.ts"]);
    minute();
    await app.tools.openPullRequest("ada", handoff("Add cart badge"));
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    ws.setHealth(app.store.task(newer.id)!.prUrl!, { checks: "failing", failing: ["vercel"] });

    minute();
    await app.tools.syncPullRequests();
    expect(app.store.agent("ada")!.taskId).toBe(older.id);
    expect(app.store.task(older.id)!.status).toBe("in_progress");
    expect(app.store.task(newer.id)).toMatchObject({ status: "review", note: "Failing CI waiting for Ada" });

    // She fixes the first and hands it in again: now the second one reaches her.
    ws.commit(app.store.task(older.id)!.branch!, "fix ci", ["src/a.ts"]);
    await app.tools.openPullRequest("ada", handoff("Add theme switch"));
    await app.tools.syncPullRequests();
    expect(app.store.agent("ada")!.taskId).toBe(newer.id);
    expect(app.store.task(newer.id)!.status).toBe("in_progress");
  });
});

describe("a ticket's part", () => {
  const BRANCH = "feature/PROJ-12-retry-uploads";
  const partSpec = (title: string) => ({ ...spec, title, acceptance: ["It retries"] });
  const partHandoff = { ...handoff("Done"), criteria: [{ criterion: 1, met: true, evidence: "a test" }] };

  it("is never parked, since it has no PR to send it back from, and still folds into its ticket", async () => {
    const ticket = await app.tools.startTicket("PROJ-12: Retry uploads", BRANCH);
    await app.tools.createTask("lead", partSpec("Retry in the client"));
    await app.tools.createTask("lead", partSpec("Show the retry state"));
    const [a, b] = app.store.tasks().filter((t) => t.partOf === ticket.id);
    await app.tools.assignTask("lead", { taskId: a!.id, workerName: "Ada" });
    // Even with every check marked passed, the part is real work in progress.
    app.store.updateTask(a!.id, { status: "in_progress", checks: [{ gate: "qa", status: "passed" }] });
    await expect(app.tools.assignTask("lead", { taskId: b!.id, workerName: "Ada" })).rejects.toThrow(
      `Ada is busy with ${a!.id} ("Retry in the client")`,
    );
    expect(app.store.task(a!.id)!.status).toBe("in_progress");

    ws.commit(app.store.task(a!.id)!.branch!, "Retry in the client");
    await expect(app.tools.openPullRequest("ada", partHandoff)).resolves.toMatch(/Folded your part/);
    expect(app.store.task(a!.id)!.status).toBe("done");
    expect(ws.commits.get(BRANCH)).toContain(`Fold "Retry in the client" into ${BRANCH}`);
  });
});
