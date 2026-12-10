// QA: edge cases of the background test run, through the real tool host with the in-memory repo.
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

function team(options: { workers?: number; startTimer?: (ms: number, fn: () => void) => () => void } = {}) {
  const ws = new MemoryWorkspace();
  const store = Store.load(initialState(ws.repoName, options.workers ?? 1, true, undefined, { qa: { enabled: true, name: "Margaret" } }), null);
  const notify = vi.fn();
  const make = () => new ToolHost(store, ws, notify, { testCommand: () => "npm test", ...(options.startTimer ? { startTimer: options.startTimer } : {}) });
  const tools = make();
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

describe("the background test run: edges (QA)", () => {
  it("runs the command in QA's desk with the ten-minute limit", async () => {
    const t = team();
    await t.built("Add theme switch");
    const spy = vi.spyOn(t.ws, "runInDesk");
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await t.tools.whenTestsDone();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("Margaret", "npm test", 600_000, { sandbox: false }); // no sandbox configured here
  });

  it("runs the tests in the sandbox while it's on, and outside it once you turn it off", async () => {
    const t = team({ workers: 2 });
    let enabled = true;
    const tools = new ToolHost(t.store, t.ws, t.notify, { testCommand: () => "npm test", sandbox: () => ({ enabled, allowedDomains: [] }) });
    const spy = vi.spyOn(t.ws, "runInDesk");
    await t.built("Add theme switch");
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    expect(spy).toHaveBeenLastCalledWith("Margaret", "npm test", 600_000, { sandbox: true });

    enabled = false;
    await t.built("Add dark mode", 1);
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenLastCalledWith("Margaret", "npm test", 600_000, { sandbox: false });
  });

  it("records a failure when the run itself can't start", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    t.ws.runInDesk = async () => {
      throw new Error("no such desk");
    };
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await t.tools.whenTestsDone();
    const after = t.store.task(task.id)!;
    expect(after.qa).toMatchObject({ passed: false, exitCode: null });
    expect(after.qa!.output).toContain("no such desk");
    expect(after.status).toBe("in_progress");
    expect(after.qaRun).toBeUndefined();
  });

  it("goes on QA's word, and tells the human, when this machine has no sandbox to run the tests in", async () => {
    // Codex on Linux without bubblewrap: its agents sandbox themselves, but Cubicle's run can't. No builder can fix that.
    const t = team();
    const task = await t.built("Add theme switch");
    t.ws.runInDesk = async () => ({ exitCode: null, output: "", noSandbox: "bubblewrap isn't installed" });
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await t.tools.whenTestsDone();
    const after = t.store.task(task.id)!;
    expect(after.qa).toMatchObject({ passed: true, verified: false });
    expect(after.checks![0]).toMatchObject({ status: "passed", note: expect.stringMatching(/Passed on QA's word: Cubicle couldn't run `npm test` without a sandbox \(bubblewrap isn't installed\)/) });
    expect(after.status).not.toBe("in_progress"); // not sent back to the builder
    expect(t.store.snapshot().messages.some((m) => m.to === "human" && /cubicle doctor/.test(m.text))).toBe(true);
  });

  it("fails a task when QA says pass but the run exits non-zero", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    t.ws.nextRuns.set("Margaret", { exitCode: 2, output: "boom" });
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await t.tools.whenTestsDone();
    expect(t.store.task(task.id)!.qa).toMatchObject({ passed: false, exitCode: 2, verified: true });
    expect(t.store.task(task.id)!.checks![0]!.status).toBe("failed");
  });

  it("fails a task when QA says fail even though the run exits zero, and keeps QA's failures", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    t.ws.nextRuns.set("Margaret", { exitCode: 0, output: "ok" });
    await t.tools.reportTests("margaret", { result: "fail", notes: "Bug.", failures: [{ test: "edge", reason: "throws" }] });
    await t.tools.whenTestsDone();
    const after = t.store.task(task.id)!;
    expect(after.qa).toMatchObject({ passed: false });
    expect(after.qa!.failures).toEqual([{ test: "edge", reason: "throws" }]);
    expect(after.status).toBe("in_progress");
  });

  it("tells QA the verdict, with the failure, when the run ends", async () => {
    const t = team();
    await t.built("Add theme switch");
    t.ws.nextRuns.set("Margaret", { exitCode: 1, output: "x" });
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await t.tools.whenTestsDone();
    expect(t.notify).toHaveBeenCalledWith("margaret", "Cubicle", expect.stringMatching(/Failed.*goes back to the builder/s), undefined, { wake: false });
  });

  it("starts no run and records no qaRun when a refusal comes first (uncommitted files)", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    t.ws.dirty.set("Margaret", ["scratch.ts"]);
    const spy = vi.spyOn(t.ws, "runInDesk");
    await expect(t.tools.reportTests("margaret", { result: "pass", notes: "Fine." })).rejects.toThrow(/Commit your tests first/);
    expect(spy).not.toHaveBeenCalled();
    expect(t.store.task(task.id)!.qaRun).toBeUndefined();
    expect(t.store.task(task.id)!.checks![0]!.status).toBe("running");

    // After QA commits, a report works and isn't called "already running".
    t.ws.dirty.delete("Margaret");
    await expect(t.tools.reportTests("margaret", { result: "pass", notes: "Fine." })).resolves.toMatch(/^Cubicle is running/);
    await t.tools.whenTestsDone();
    expect(t.store.task(task.id)!.status).toBe("review");
  });

  it("refuses a failing report without failures at once, with no run", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    const spy = vi.spyOn(t.ws, "runInDesk");
    await expect(t.tools.reportTests("margaret", { result: "fail", notes: "Bad." })).rejects.toThrow(/needs failures/);
    expect(spy).not.toHaveBeenCalled();
    expect(t.store.task(task.id)!.qaRun).toBeUndefined();
  });

  it("pushes QA's tests only after the run ends", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    t.ws.commit(task.branch!, "Add edge tests", ["src/theme.edge.test.ts"]);
    const push = vi.spyOn(t.ws, "openPullRequest");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", testsAdded: ["src/theme.edge.test.ts"], notes: "Edges." });
    expect(push).not.toHaveBeenCalled();
    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(push).toHaveBeenCalledTimes(1);
    expect(t.store.task(task.id)!.qa).toMatchObject({ passed: true, testsAdded: ["src/theme.edge.test.ts"] });
  });

  it("refuses another report once the run has ended and the task moved on, without calling it running", async () => {
    const t = team();
    await t.built("Add theme switch");
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await t.tools.whenTestsDone();
    await expect(t.tools.reportTests("margaret", { result: "pass", notes: "Again." })).rejects.toThrow();
    await expect(t.tools.reportTests("margaret", { result: "pass", notes: "Again." })).rejects.not.toThrow(/already running/);
  });

  it("records nothing, and frees QA after the run, when the PR was closed during it", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    t.ws.pullRequests.get(task.prUrl!)!.state = "closed";
    await t.tools.syncPullRequests();
    expect(t.ws.desks.has("Margaret")).toBe(true);
    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    const after = t.store.task(task.id)!;
    expect(after.qa).toBeUndefined();
    expect(after.qaRun).toBeUndefined();
    expect(t.store.agent("margaret")!.taskId).toBeNull();
  });

  it("frees QA and lets the waiting task follow when the merged task's run ends", async () => {
    const t = team({ workers: 2 });
    const first = await t.built("Add theme switch", 0);
    const second = await t.built("Add a footer", 1);
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    t.ws.merge(first.prUrl!);
    await t.tools.syncPullRequests();
    expect(t.store.agent("margaret")!.taskId).toBe(first.id);
    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.store.task(first.id)!.qa).toBeUndefined();
    expect(t.store.agent("margaret")!.taskId).toBe(second.id);
  });

  it("handles one task after another: the second isn't refused as already running", async () => {
    const t = team({ workers: 2 });
    const first = await t.built("Add theme switch", 0);
    const second = await t.built("Add a footer", 1);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await t.tools.whenTestsDone();
    expect(t.store.task(first.id)!.status).toBe("review");
    await expect(t.tools.reportTests("margaret", { result: "pass", notes: "Fine." })).resolves.toMatch(/^Cubicle is running/);
    await t.tools.whenTestsDone();
    expect(t.store.task(second.id)!.status).toBe("review");
  });

  it("stops the timer when the run ends first, and a late timer does nothing", async () => {
    let fire = () => {};
    const stop = vi.fn();
    const t = team({
      startTimer: (_ms, fn) => {
        fire = fn;
        return stop;
      },
    });
    const task = await t.built("Add theme switch");
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await t.tools.whenTestsDone();
    expect(stop).toHaveBeenCalled();
    fire();
    await t.tools.whenTestsDone();
    expect(t.store.task(task.id)).toMatchObject({ status: "review", qa: { passed: true, verified: true } });
  });

  it("keeps QA's desk during a timed-out run's wait, and records the timeout once", async () => {
    let fire = () => {};
    const t = team({
      startTimer: (_ms, fn) => {
        fire = fn;
        return () => {};
      },
    });
    const task = await t.built("Add theme switch");
    t.ws.nextRuns.set("Margaret", held().run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await t.tools.reconcileChecks();
    expect(t.store.agent("margaret")!.taskId).toBe(task.id);
    fire();
    fire(); // the limit firing twice still records it once
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(t.store.agent("margaret")!.taskId).toBe(task.id); // still kept while the run is stopped
    fire(); // the stop grace passes
    await t.tools.whenTestsDone();
    expect(t.store.task(task.id)!.qa!.failures.filter((f) => f.reason.includes("10 minutes"))).toHaveLength(1);
  });

  it("goes back to QA after a restart, and frees QA if the task moved on during the lost run", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    t.ws.nextRuns.set("Margaret", held().run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    t.ws.merge(task.prUrl!);
    const restarted = t.make();
    await t.tools.syncPullRequests(); // the old process still holds the run
    restarted.resumeTestRuns();
    await restarted.whenTestsDone();
    expect(t.store.task(task.id)!.qaRun).toBeUndefined();
    expect(t.notify).not.toHaveBeenCalledWith("margaret", "Cubicle", expect.stringContaining("Report your result again"));
  });

  it("does nothing on start when no run was under way", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    t.make().resumeTestRuns();
    expect(t.notify).not.toHaveBeenCalledWith("margaret", "Cubicle", expect.stringContaining("restarted"));
    expect(t.store.task(task.id)!.checks![0]!.note).not.toContain("restarted");
  });

  it("runs nothing and sets no qaRun when no test command is known", async () => {
    const t = team();
    const task = await t.built("Add theme switch");
    const none = new ToolHost(t.store, t.ws, t.notify, { testCommand: () => null });
    const spy = vi.spyOn(t.ws, "runInDesk");
    await none.reportTests("margaret", { result: "pass", notes: "Manual." });
    expect(spy).not.toHaveBeenCalled();
    expect(t.store.task(task.id)!.qaRun).toBeUndefined();
    expect(t.store.task(task.id)!.status).toBe("review");
  });
});
