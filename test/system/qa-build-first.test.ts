// QA's test run builds first when the repo has a build and no test command is
// set. Through the real tool host with the in-memory repo (no port needed).
import { describe, expect, it } from "vitest";
import { Store } from "../../src/server/core/store.js";
import { DEMO_STACK } from "../../src/server/core/stack.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import type { ProjectStack } from "../../src/shared/types.js";

const spec = { description: "Context.", goal: "Prices", acceptance: ["It formats"], risk: "low" as const, title: "Add a price formatter" };
const handoff = {
  title: "Add a price formatter",
  body: "Adds it.",
  tested: { commands: ["npm test"] },
  criteria: [{ criterion: 1, met: true, evidence: "price.test.ts" }],
};

/** A task handed to QA, with the given stack and configured test command. */
async function atQa(stack: ProjectStack | null, configured?: string | null) {
  const ws = new MemoryWorkspace(undefined, undefined, { hasRemote: false });
  const store = Store.load(initialState(ws.repoName, 1, true, undefined, { qa: { enabled: true, name: "Margaret" } }), null);
  store.setStack(stack);
  const tools = new ToolHost(store, ws, () => undefined, configured === undefined ? {} : { testCommand: () => configured });
  await tools.createTask("lead", spec);
  const task = store.tasks()[0]!;
  const worker = store.workers()[0]!;
  await tools.assignTask("lead", { taskId: task.id, workerName: worker.name });
  ws.commit(store.task(task.id)!.branch!, "Add a price formatter", ["src/price.ts"]);
  await tools.openPullRequest(worker.id, handoff);
  return { tools, store, ws, task };
}

const qaCheck = (store: Store, id: string) => store.task(id)!.checks!.find((c) => c.gate === "qa")!;

describe("QA's run with a build first", () => {
  it("tells QA in get_my_task that Cubicle builds first, naming both commands", async () => {
    const { tools } = await atQa(DEMO_STACK);
    const brief = await tools.getMyTask("margaret");
    expect(brief).toContain("running: npm run build && npm test");
    expect(brief).toContain("Cubicle builds first (`npm run build`), then runs `npm test`");
  });

  it("says in the QA check note that Cubicle built first, and records the full command", async () => {
    const { tools, store, task } = await atQa(DEMO_STACK);
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    expect(store.task(task.id)!.qa).toMatchObject({ passed: true, command: "npm run build && npm test", exitCode: 0 });
    const note = qaCheck(store, task.id).note;
    expect(note).toContain("Cubicle built first");
    expect(note).toContain("`npm run build`");
    expect(note).toContain("`npm test`");
  });

  it("leaves a configured command alone: no build, no mention of one", async () => {
    const { tools, store, task } = await atQa(DEMO_STACK, "make check");
    const brief = await tools.getMyTask("margaret");
    expect(brief).toContain("running: make check");
    expect(brief).not.toContain("builds first");
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    expect(store.task(task.id)!.qa!.command).toBe("make check");
    expect(qaCheck(store, task.id).note).not.toContain("built first");
  });

  it("treats a blank configured command as not set", async () => {
    const { tools, store, task } = await atQa(DEMO_STACK, "   ");
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    expect(store.task(task.id)!.qa!.command).toBe("npm run build && npm test");
  });

  it("runs the test alone when the stack has no build", async () => {
    const { tools, store, task } = await atQa({ ...DEMO_STACK, build: null });
    expect(await tools.getMyTask("margaret")).not.toContain("builds first");
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    expect(store.task(task.id)!.qa!.command).toBe("npm test");
  });

  it("runs nothing when no stack and no command are known: QA's word only", async () => {
    const { tools, store, task } = await atQa(null);
    expect(await tools.getMyTask("margaret")).toContain("No test command is known");
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    expect(store.task(task.id)!.qa).toMatchObject({ passed: true, verified: false });
  });

  it("a failed run still names the full command in the note", async () => {
    const { tools, store, ws, task } = await atQa(DEMO_STACK);
    ws.nextRuns.set("Margaret", { exitCode: 2, output: "build broke" });
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    expect(store.task(task.id)!.qa).toMatchObject({ passed: false, exitCode: 2 });
    expect(qaCheck(store, task.id).note).toContain("npm run build && npm test");
  });
});
