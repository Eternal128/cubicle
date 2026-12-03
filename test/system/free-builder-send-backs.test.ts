// More edges for freeing a builder whose task passed every check: review comments,
// a task moved back to assigned, queued send-backs and a ticket's part.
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

/** Stands in for Ada's turn on the send-back: it takes the notice from her inbox. */
const readsHerMail = () => app.orchestrator.forget("ada");

async function newTask(title: string) {
  await app.tools.createTask("lead", { ...spec, title });
  return app.store.tasks().find((t) => t.title === title)!;
}

/** Ada builds a task and its PR passes QA. */
async function passedChecks(title: string) {
  const task = await newTask(title);
  await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
  ws.commit(app.store.task(task.id)!.branch!, title, ["src/a.ts"]);
  await app.tools.openPullRequest("ada", handoff(title));
  await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
  await app.tools.whenTestsDone();
  return app.store.task(task.id)!;
}

describe("a send-back that comes from a person's review", () => {
  it("keeps the builder busy, so the review comments are not lost", async () => {
    const first = await passedChecks("Add theme switch");
    ws.addFeedback(first.prUrl!, { author: "sam", bot: false, kind: "comment", body: "Please rename this." });
    await app.tools.syncPullRequests();
    expect(app.store.task(first.id)).toMatchObject({ status: "in_progress", note: "Addressing review feedback from sam" });

    const second = await newTask("Add cart badge");
    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(
      `Ada is busy with ${first.id} ("Add theme switch")`,
    );
    expect(app.store.task(first.id)!.status).toBe("in_progress");
    expect(app.store.agent("ada")!.taskId).toBe(first.id);
  });

  it("stays busy after she sets her own note, since the kind is not read from the note", async () => {
    const first = await passedChecks("Add theme switch");
    ws.addFeedback(first.prUrl!, { author: "sam", bot: false, kind: "comment", body: "Please rename this." });
    await app.tools.syncPullRequests();
    // The prompt tells builders to set a note; that replaces the one Cubicle wrote.
    await app.tools.updateTask("ada", { status: "in_progress", note: "Renaming it" });
    expect(app.store.task(first.id)!.note).toBe("Renaming it");

    const second = await newTask("Add cart badge");
    await expect(app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).rejects.toThrow(/Ada is busy with /);
    expect(app.store.task(first.id)!.status).toBe("in_progress");
  });

  it("parks a failing-CI send-back as 'Failing CI' even after she sets her own note", async () => {
    const first = await passedChecks("Add theme switch");
    ws.setHealth(first.prUrl!, { checks: "failing", failing: ["vercel"] });
    await app.tools.syncPullRequests();
    await app.tools.updateTask("ada", { status: "in_progress", note: "Looking at it" });
    readsHerMail();

    const second = await newTask("Add cart badge");
    await app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" });
    expect(app.store.task(first.id)).toMatchObject({ status: "review", note: "Failing CI waiting for Ada" });
  });
});

describe("a task moved back to assigned", () => {
  it("keeps its builder busy: nothing was sent back to them", async () => {
    const first = await passedChecks("Add theme switch");
    ws.setHealth(first.prUrl!, { checks: "failing", failing: ["vercel"] });
    await app.tools.syncPullRequests();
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
    await app.tools.whenTestsDone();
    ws.setHealth(app.store.task(older.id)!.prUrl!, { checks: "failing", failing: ["vercel"] });
    await app.tools.syncPullRequests();
    expect(app.store.task(older.id)!.status).toBe("in_progress");

    // The lead moves Ada on, so that send-back waits. The new task then fails CI too.
    minute();
    readsHerMail();
    await app.tools.assignTask("lead", { taskId: newer.id, workerName: "Ada" });
    ws.commit(app.store.task(newer.id)!.branch!, "cart", ["src/b.ts"]);
    minute();
    await app.tools.openPullRequest("ada", handoff("Add cart badge"));
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await app.tools.whenTestsDone();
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
