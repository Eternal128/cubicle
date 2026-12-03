// report_tests returns at once while Cubicle runs the tests in the background,
// through the real tool host with the in-memory repo. A promise the test
// resolves holds each run open, and an injected timer stands in for the clock.
import { describe, expect, it, vi } from "vitest";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

type Run = { exitCode: number; output: string };
/** A run the test ends by hand. */
function held(): { run: Promise<Run>; finish: (run: Run) => void } {
  let finish!: (run: Run) => void;
  const run = new Promise<Run>((resolve) => (finish = resolve));
  return { run, finish };
}

const spec = { description: "Context.", goal: "Theme switch", acceptance: ["It switches"], risk: "low" as const };
const handoff = { title: "Add theme switch", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "Header.tsx" }] };

/** A team built by hand (builders and Margaret on QA), so a test can inject the notifier and the timer. */
function team(options: { workers?: number; startTimer?: (ms: number, fn: () => void) => () => void } = {}) {
  const ws = new MemoryWorkspace();
  const store = Store.load(initialState(ws.repoName, options.workers ?? 1, true, undefined, { qa: { enabled: true, name: "Margaret" } }), null);
  const notify = vi.fn();
  const make = () => new ToolHost(store, ws, notify, { testCommand: () => "npm test", ...(options.startTimer ? { startTimer: options.startTimer } : {}) });
  const tools = make();

  /** A task built by the nth builder and handed to checks. */
  async function built(title: string, nth = 0) {
    const worker = store.workers()[nth]!;
    await tools.createTask("lead", { ...spec, title });
    const task = store.tasks().find((t) => t.title === title)!;
    await tools.assignTask("lead", { taskId: task.id, workerName: worker.name });
    ws.commit(store.task(task.id)!.branch!, title, ["src/theme.ts"]);
    await tools.openPullRequest(worker.id, { ...handoff, title });
    return store.task(task.id)!;
  }
  return { ws, store, notify, tools, make, built };
}

/** Lets promise callbacks run; nothing waits on a clock. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("Cubicle's background test run", () => {
  it("returns before the tests end, keeps QA's desk, then records the verdict and moves on", async () => {
    const t = team({ workers: 2 });
    const first = await t.built("Add theme switch", 0);
    const second = await t.built("Add a footer", 1);
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);

    const reply = await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." }); // resolves while the run is still open
    expect(reply).toBe("Cubicle is running `npm test` now. You'll hear the result when it ends.");
    expect(t.store.task(first.id)!.checks![0]).toMatchObject({ gate: "qa", status: "running", note: "Cubicle is running `npm test`" });
    expect(t.store.task(first.id)!.qa).toBeUndefined();

    // Nothing frees or re-dispatches QA while the run goes.
    await t.tools.reconcileChecks();
    await t.tools.syncPullRequests();
    expect(t.store.agent("margaret")!.taskId).toBe(first.id);
    expect(t.ws.desks.get("Margaret")?.branch).toBe(first.branch);
    expect(t.store.task(second.id)!.note).toBe("Waiting for Margaret (QA)");

    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.store.task(first.id)).toMatchObject({ status: "review", qa: { passed: true, verified: true, exitCode: 0 } });
    expect(t.store.task(first.id)!.qaRun).toBeUndefined();
    expect(t.store.agent("margaret")!.taskId).toBe(second.id); // the waiting task follows
    expect(t.ws.desks.get("Margaret")?.branch).toBe(second.branch);
    expect(t.notify).toHaveBeenCalledWith("margaret", "Cubicle", expect.stringContaining("`npm test` passed"), undefined, { wake: false });
  });

  it("sends a failed run back to the builder, as before", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Looks fine." });
    run.finish({ exitCode: 1, output: "✗ theme › remembers" });
    await t.tools.whenTestsDone();
    expect(t.store.task(task.id)).toMatchObject({ status: "in_progress", qa: { passed: false, exitCode: 1 } });
    expect(t.store.agent(task.assigneeId!)!.taskId).toBe(task.id);
    expect(t.store.agent("margaret")!.taskId).toBeNull();
  });

  it("refuses a second report for the same task while the run goes", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await expect(t.tools.reportTests("margaret", { result: "pass", notes: "Fine." })).rejects.toThrow(
      `Cubicle is already running the tests for ${task.id}. You'll be told when they finish.`,
    );
    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
  });

  it("records nothing, and frees QA when the run ends, if the PR was merged during it", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });

    t.ws.merge(task.prUrl!);
    await t.tools.syncPullRequests();
    expect(t.store.task(task.id)!.status).toBe("done");
    expect(t.ws.desks.has("Margaret")).toBe(true); // the run is still using it
    expect(t.store.agent("margaret")!.taskId).toBe(task.id);

    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.store.task(task.id)!.qa).toBeUndefined();
    expect(t.store.task(task.id)!.qaRun).toBeUndefined();
    expect(t.store.agent("margaret")!.taskId).toBeNull();
    expect(t.ws.desks.has("Margaret")).toBe(false);
  });

  it("still records the verdict when the human pauses QA during the run", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    t.store.updateAgent("margaret", { paused: true });
    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.store.task(task.id)).toMatchObject({ status: "review", qa: { passed: true } });
    expect(t.store.agent("margaret")!.taskId).toBeNull();
  });

  it("runs nothing in the background when no test command is known: QA's word only", async () => {
    const t = team();
    t.store.setStack(null);
    const none = new ToolHost(t.store, t.ws, t.notify, { testCommand: () => null });
    const task = await t.built("Add theme switch");
    const reply = await none.reportTests("margaret", { result: "pass", notes: "Manual check." });
    expect(reply).toMatch(/^Recorded\. Passed \(no test command to verify with\)/);
    expect(t.store.task(task.id)!.qa).toMatchObject({ passed: true, verified: false });
  });

  it("records a run past the time limit as failed, with a clear note, using an injected timer", async () => {
    const timers = new Map<number, () => void>();
    const t = team({
      startTimer: (ms, fn) => {
        timers.set(ms, fn);
        return () => {};
      },
    });
    const built = await t.built("Add theme switch");
    t.ws.nextRuns.set("Margaret", held().run); // never ends
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    expect([...timers.keys()]).toEqual([10 * 60_000]);
    timers.get(10 * 60_000)!(); // the ten minutes pass
    await settle();
    expect([...timers.keys()]).toEqual([10 * 60_000, 30_000]); // the run is being stopped: a short grace
    expect(t.ws.desks.has("Margaret")).toBe(true); // her desk stays while its processes go
    timers.get(30_000)!(); // they never ended: the grace passes
    await t.tools.whenTestsDone();
    const task = t.store.task(built.id)!;
    expect(task.qa).toMatchObject({ passed: false, verified: false, exitCode: null });
    expect(task.qa!.failures[0]).toEqual({ test: "npm test", reason: "didn't finish in 10 minutes, so Cubicle stopped it" });
    expect(task.checks![0]).toMatchObject({ status: "failed", note: "Failed: `npm test` didn't finish in 10 minutes" });
    expect(task.status).toBe("in_progress"); // back to the builder
  });

  it("records the verdict when the run itself leaves new untracked files (coverage, reports)", async () => {
    const t = team();
    const built = await t.built("Add theme switch");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    t.ws.untracked.set("Margaret", ["coverage/lcov.info", "junit.xml"]); // what the test command wrote
    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.store.task(built.id)!.qa).toMatchObject({ passed: true, verified: true });
  });

  it("still records nothing when a tracked file changed during the run", async () => {
    const t = team();
    const built = await t.built("Add theme switch");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    t.ws.dirty.set("Margaret", ["src/theme.ts"]);
    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.store.task(built.id)!.qa).toBeUndefined();
    expect(t.notify).toHaveBeenCalledWith("margaret", "Cubicle", expect.stringContaining("nothing was recorded"));
  });

  it("tells QA when the task moved on while the tests ran", async () => {
    const t = team();
    const built = await t.built("Add theme switch");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    t.ws.merge(built.prUrl!);
    await t.tools.syncPullRequests();
    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.notify).toHaveBeenCalledWith("margaret", "Cubicle", expect.stringContaining("moved on while the tests ran"), undefined, { wake: false });
  });

  it("doesn't hand QA's check back when her turn fails while Cubicle runs her tests", async () => {
    const t = team();
    const built = await t.built("Add theme switch");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    t.store.updateAgent("margaret", { status: "error" }); // her turn goes on after report_tests, and fails
    const from = t.ws.calls.length;
    await t.tools.afterTurn("margaret");
    expect(t.ws.calls.slice(from)).toEqual([]); // her desk isn't removed (or made again) under the running tests
    expect(t.store.agent("margaret")!.taskId).toBe(built.id);
    expect(t.store.task(built.id)!.checks!.find((c) => c.gate === "qa")!.status).toBe("running");
    expect(t.ws.desks.has("Margaret")).toBe(true); // the run is still in her desk
    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.store.task(built.id)!.qa).toMatchObject({ passed: true, verified: true });
  });

  it("puts the check back to QA to report again after a restart mid-run", async () => {
    const t = team();
    const built = await t.built("Add theme switch");
    t.ws.nextRuns.set("Margaret", held().run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    expect(t.store.task(built.id)!.qaRun).toMatchObject({ command: "npm test" });

    const restarted = t.make(); // a new process: the old run is gone
    restarted.resumeTestRuns();
    const task = t.store.task(built.id)!;
    expect(task.qaRun).toBeUndefined();
    expect(task.checks![0]).toMatchObject({ status: "running", note: "Cubicle restarted during the test run: Margaret reports again" });
    expect(t.notify).toHaveBeenCalledWith("margaret", "Cubicle", expect.stringContaining("Report your result again with report_tests"));

    // QA reports again and the new run is recorded.
    await restarted.reportTests("margaret", { result: "pass", notes: "Fine." });
    await restarted.whenTestsDone();
    expect(t.store.task(built.id)).toMatchObject({ status: "review", qa: { passed: true } });
  });

  it("records nothing, and tells QA, when pushing QA's tests fails after the run", async () => {
    const t = team();
    const built = await t.built("Add theme switch");
    t.ws.commit(built.branch!, "Add edge-case tests", ["src/theme.edge.test.ts"]);
    t.ws.openPullRequest = async () => {
      throw new Error("remote rejected the push");
    };
    await t.tools.reportTests("margaret", { result: "pass", testsAdded: ["src/theme.edge.test.ts"], notes: "Edge cases." });
    await t.tools.whenTestsDone();
    const task = t.store.task(built.id)!;
    expect(task.qa).toBeUndefined();
    expect(task.qaRun).toBeUndefined();
    expect(task.checks![0]!.status).toBe("running"); // QA still holds it and can report again
    expect(t.store.agent("margaret")!.taskId).toBe(built.id);
    expect(t.notify).toHaveBeenCalledWith("margaret", "Cubicle", expect.stringContaining("Couldn't push your tests: remote rejected the push"));
  });
});
