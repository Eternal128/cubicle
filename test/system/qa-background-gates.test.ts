// Security: the pre-run gates (tests only, secrets, AI attribution, removed tests) judged one head.
// QA's turn goes on while Cubicle runs the tests, so a later commit or edit must never be pushed or marked verified.
import { describe, expect, it, vi } from "vitest";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

type Run = { exitCode: number; output: string };
function held(): { run: Promise<Run>; finish: (run: Run) => void } {
  let finish!: (run: Run) => void;
  const run = new Promise<Run>((resolve) => (finish = resolve));
  return { run, finish };
}

const spec = { description: "Context.", goal: "Theme switch", acceptance: ["It switches"], risk: "low" as const };
const handoff = { title: "Add theme switch", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "Header.tsx" }] };

async function setup() {
  const ws = new MemoryWorkspace();
  const store = Store.load(initialState(ws.repoName, 1, true, undefined, { qa: { enabled: true, name: "Margaret" } }), null);
  const notify = vi.fn();
  const tools = new ToolHost(store, ws, notify, { testCommand: () => "npm test" });
  const worker = store.workers()[0]!;
  await tools.createTask("lead", { ...spec, title: handoff.title });
  const task = store.tasks()[0]!;
  await tools.assignTask("lead", { taskId: task.id, workerName: worker.name });
  const branch = store.task(task.id)!.branch!;
  ws.commit(branch, "Add theme switch", ["src/theme.ts"]);
  await tools.openPullRequest(worker.id, handoff);
  // QA commits a clean test, reports, and the held run starts.
  ws.commit(branch, "Add tests", ["src/theme.test.ts"]);
  const push = vi.spyOn(ws, "openPullRequest");
  const run = held();
  ws.nextRuns.set("Margaret", run.run);
  await tools.reportTests("margaret", { result: "pass", testsAdded: ["src/theme.test.ts"], notes: "Tests." });
  return { ws, store, notify, tools, task, branch, push, run };
}

async function expectNothingRecorded(t: Awaited<ReturnType<typeof setup>>) {
  t.run.finish({ exitCode: 0, output: "ok" });
  await t.tools.whenTestsDone();
  const after = t.store.task(t.task.id)!;
  expect(t.push).not.toHaveBeenCalled();
  expect(after.qa).toBeUndefined();
  expect(after.qaRun).toBeUndefined();
  expect(after.status).toBe("checks");
  expect(after.checks!.find((c) => c.gate === "qa")!.status).toBe("running");
  expect(t.notify).toHaveBeenCalledWith("margaret", "Cubicle", expect.stringMatching(/changed while the tests ran.*report_tests again/s));
}

describe("the background test run: what gets pushed is what was checked", () => {
  it("records and pushes nothing when QA commits a non-test file during the run", async () => {
    const t = await setup();
    t.ws.commit(t.branch, "Tweak the app", ["src/app.ts"]);
    await expectNothingRecorded(t);
  });

  it("records and pushes nothing when QA commits a secret during the run", async () => {
    const t = await setup();
    t.ws.commit(t.branch, "Add env", [".env"]);
    await expectNothingRecorded(t);
  });

  it("records and pushes nothing when QA leaves uncommitted edits at the end of the run", async () => {
    const t = await setup();
    t.ws.dirty.set("Margaret", ["package.json"]);
    await expectNothingRecorded(t);
  });

  it("runs every gate again when QA reports on the new head", async () => {
    const t = await setup();
    t.ws.commit(t.branch, "Tweak the app", ["src/app.ts"]);
    t.run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    await expect(t.tools.reportTests("margaret", { result: "pass", notes: "Again." })).rejects.toThrow(/QA only changes test files.*src\/app\.ts/s);
    expect(t.push).not.toHaveBeenCalled();
  });

  it("pushes the exact commit that was checked, not whatever the branch is at", async () => {
    const t = await setup();
    const head = await t.ws.branchHead(t.branch);
    t.run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.push).toHaveBeenCalledTimes(1);
    expect(t.push).toHaveBeenCalledWith(t.branch, expect.any(String), expect.any(String), head);
    expect(t.store.task(t.task.id)!.qa).toMatchObject({ passed: true, verified: true });
  });

  it.each([0, 1])("records no verdict when the task is finished while QA's tests are being pushed (exit %i)", async (exitCode) => {
    const t = await setup();
    t.push.mockImplementationOnce(async () => {
      await t.tools.markDone(t.task.id);
      return null;
    });
    t.run.finish({ exitCode, output: "ran" });
    await t.tools.whenTestsDone();
    const after = t.store.task(t.task.id)!;
    expect(after.status).toBe("done");
    expect(after.qa).toBeUndefined();
    expect(after.checks!.find((c) => c.gate === "qa")!.status).toBe("skipped");
    expect(t.store.agent("margaret")!.taskId).toBeNull();
    expect(t.notify).toHaveBeenLastCalledWith("margaret", "Cubicle", expect.stringContaining("moved on while the tests ran"), undefined, { wake: false });
  });
});
