// QA: the background test run uses the injected clock, refuses a repeat with the spec's sentence, and keeps the desk until the run ends.
import { describe, expect, it, vi } from "vitest";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

type Run = { exitCode: number; output: string };
const spec = { description: "Context.", goal: "Theme switch", acceptance: ["It switches"], risk: "low" as const };
const handoff = { title: "Add theme switch", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "Header.tsx" }] };

async function setup() {
  const ws = new MemoryWorkspace();
  const store = Store.load(initialState(ws.repoName, 1, true, undefined, { qa: { enabled: true, name: "Margaret" } }), null);
  const notify = vi.fn();
  const tools = new ToolHost(store, ws, notify, { testCommand: () => "npm test", now: () => 1_234_000 });
  const worker = store.workers()[0]!;
  await tools.createTask("lead", { ...spec, title: "Add theme switch" });
  const task = store.tasks()[0]!;
  await tools.assignTask("lead", { taskId: task.id, workerName: worker.name });
  ws.commit(store.task(task.id)!.branch!, "Add theme switch", ["src/theme.ts"]);
  await tools.openPullRequest(worker.id, handoff);
  let finish!: (run: Run) => void;
  ws.nextRuns.set("Margaret", new Promise<Run>((resolve) => (finish = resolve)));
  return { ws, store, tools, task, finish };
}

describe("the background test run: clock and repeats (QA)", () => {
  it("stamps the run's start with the injected clock and names the command in the check note", async () => {
    const t = await setup();
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    const running = t.store.task(t.task.id)!;
    expect(running.qaRun).toEqual({ command: "npm test", startedAt: 1_234_000 });
    expect(running.checks!.find((c) => c.gate === "qa")!.note).toBe("Cubicle is running `npm test`");
    t.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
  });

  it("refuses a second report with the plain sentence, and the first run still records once", async () => {
    const t = await setup();
    await t.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await expect(t.tools.reportTests("margaret", { result: "pass", notes: "Again." })).rejects.toThrow(
      `Cubicle is already running the tests for ${t.task.id}. You'll be told when they finish.`,
    );
    expect(t.store.agent("margaret")!.taskId).toBe(t.task.id);
    t.finish({ exitCode: 0, output: "ok" });
    await t.tools.whenTestsDone();
    expect(t.store.task(t.task.id)).toMatchObject({ status: "review", qa: { passed: true, verified: true } });
    expect(t.store.task(t.task.id)!.qaRun).toBeUndefined();
  });
});
