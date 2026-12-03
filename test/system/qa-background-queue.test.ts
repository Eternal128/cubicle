// QA: two tasks competing for one QA while a background test run is held open.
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

const spec = { description: "Context.", goal: "Goal", acceptance: ["Works"], risk: "low" as const };
const handoff = { body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "x.ts" }] };

function team() {
  const ws = new MemoryWorkspace();
  const store = Store.load(initialState(ws.repoName, 2, true, undefined, { qa: { enabled: true, name: "Margaret" } }), null);
  const notify = vi.fn();
  const tools = new ToolHost(store, ws, notify, { testCommand: () => "npm test" });
  async function built(title: string, nth: number) {
    const worker = store.workers()[nth]!;
    await tools.createTask("lead", { ...spec, title });
    const task = store.tasks().find((t) => t.title === title)!;
    await tools.assignTask("lead", { taskId: task.id, workerName: worker.name });
    ws.commit(store.task(task.id)!.branch!, title, ["src/" + nth + ".ts"]);
    await tools.openPullRequest(worker.id, { ...handoff, title });
    return store.task(task.id)!;
  }
  return { ws, store, notify, tools, built };
}

describe("the background test run with a waiting task (QA)", () => {
  it("keeps QA on the first task while its run is held, then hands QA to the waiting task", async () => {
    const t = team();
    const first = await t.built("First", 0);
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });

    const second = await t.built("Second", 1);
    expect(t.store.agent("margaret")!.taskId).toBe(first.id);
    expect(t.store.task(second.id)!.checks!.find((c) => c.gate === "qa")!.status).not.toBe("passed");
    expect(t.store.task(second.id)!.status).toBe("checks");

    run.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.store.task(first.id)!.status).toBe("review");
    expect(t.store.agent("margaret")!.taskId).toBe(second.id);

    // The second task's own report is a fresh run, not refused as "already running".
    await expect(t.tools.reportTests("margaret", { result: "pass", notes: "Fine." })).resolves.toMatch(/^Cubicle is running/);
    await t.tools.whenTestsDone();
    expect(t.store.task(second.id)!.status).toBe("review");
  });

  it("sends the first task back on a failed run and still gives QA to the waiting task", async () => {
    const t = team();
    const first = await t.built("First", 0);
    const run = held();
    t.ws.nextRuns.set("Margaret", run.run);
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    const second = await t.built("Second", 1);

    run.finish({ exitCode: 1, output: "nope" });
    await t.tools.whenTestsDone();
    expect(t.store.task(first.id)).toMatchObject({ status: "in_progress", qa: { passed: false } });
    expect(t.store.agent("margaret")!.taskId).toBe(second.id);
  });
});
