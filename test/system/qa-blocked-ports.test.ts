// QA found nothing wrong, but Cubicle's sandboxed test run failed where the
// sandbox stops tests opening a local port (macOS, ADR 026). No code change
// fixes that, so the task waits for the human instead of looping back to its
// builder.
import { afterEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { PORTS_PASS, PORTS_SEND_BACK } from "../../src/server/core/tool-host.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
afterEach(() => app.close());

const spec = { description: "Context.", goal: "Invite links", acceptance: ["A link works once"], risk: "low" as const };
const handoff = { title: "Add invite links", body: "Adds them.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "invites.test.js" }] };
const EPERM = "✗ auth › signs in\n  Error: listen EPERM: operation not permitted 127.0.0.1\n38 failed, 62 passed";

/** Linus builds it, Margaret reports a pass, and Cubicle's run prints `output`. */
async function qaRun(output: string, result: "pass" | "fail" = "pass", sandbox = true) {
  app = await demoApp({ checkers: ["qa", "reviewer"], sandbox });
  const ws = app.workspace as MemoryWorkspace;
  await app.tools.createTask("lead", { ...spec, title: "Add invite links" });
  const task = app.store.tasks()[0]!;
  await app.tools.assignTask("lead", { taskId: task.id, workerName: "Linus" });
  ws.commit(app.store.task(task.id)!.branch!, "Add invite links", ["src/invites.js"]);
  await app.tools.openPullRequest("linus", handoff);
  ws.nextRuns.set("Margaret", { exitCode: 1, output });
  await app.tools.reportTests("margaret", result === "pass" ? { result, notes: "Every line checked." } : { result, failures: [{ test: "invites › twice", reason: "second use worked" }] });
  await app.tools.whenTestsDone();
  return task.id;
}
const card = () => app.store.snapshot().actionItems.find((i) => i.blockedPorts);
const qaCheck = (id: string) => app.store.task(id)!.checks!.find((c) => c.gate === "qa")!;

describe("a QA run the sandbox's port block failed", () => {
  it("waits for the human instead of going back to the builder", async () => {
    const id = await qaRun(EPERM);
    expect(app.store.task(id)).toMatchObject({ status: "checks", assigneeId: "linus" });
    expect(qaCheck(id)).toMatchObject({ status: "failed", note: expect.stringMatching(/can't open a local port \(listen EPERM\)\. Waiting for you/) });
    expect(app.store.agent("linus")!.taskId).toBeNull(); // not handed back
    expect(card()).toMatchObject({ agentId: "lead", blockedPorts: { taskId: id }, answer: null });
    expect(card()!.question).toMatch(/Margaret found nothing wrong with "Add invite links", but Cubicle's run of `.*npm test` failed: its output shows `listen EPERM`/);
    expect(card()!.options!.map((o) => o.label)).toEqual([PORTS_PASS, PORTS_SEND_BACK]);
  });

  it("keeps waiting when the builder's turn ends or Cubicle syncs before you answer", async () => {
    const id = await qaRun(EPERM);
    await app.tools.afterTurn("linus"); // the builder is free, and the task has a failed check
    await app.tools.reconcileChecks();
    expect(app.store.task(id)).toMatchObject({ status: "checks" });
    expect(app.store.agent("linus")!.taskId).toBeNull();
    expect(card()).toMatchObject({ answer: null });
    expect(card()!.dismissed).toBeFalsy();
    await app.tools.answer(card()!.id, PORTS_PASS);
    expect(qaCheck(id).status).toBe("passed");
  });

  it("passes QA's check and goes on to the next check when you'll run the tests", async () => {
    const id = await qaRun(EPERM);
    await app.tools.answer(card()!.id, PORTS_PASS);
    expect(qaCheck(id)).toMatchObject({ status: "passed", note: expect.stringMatching(/run the tests yourself before you merge/) });
    expect(app.store.task(id)!.checks!.find((c) => c.gate === "review")!.status).toBe("running");
  });

  it("records the pass on QA's result, so the board and the next checkers don't say it found problems", async () => {
    const id = await qaRun(EPERM);
    await app.tools.answer(card()!.id, PORTS_PASS);
    expect(app.store.task(id)!.qa).toMatchObject({ passed: true, notes: expect.stringMatching(/^The human passed this: .*sandbox blocks local ports/) });
  });

  it("can't be dismissed, so the task can't drift back to the builder unanswered", async () => {
    const id = await qaRun(EPERM);
    expect(() => app.tools.dismiss(card()!.id)).toThrow(/waits on this one/);
    await app.tools.afterTurn("linus");
    expect(app.store.task(id)).toMatchObject({ status: "checks" });
    expect(app.store.agent("linus")!.taskId).toBeNull();
  });

  it("stops the lead waiting once you answer", async () => {
    await qaRun(EPERM);
    app.store.updateAgent("lead", { status: "waiting" });
    await app.tools.answer(card()!.id, PORTS_PASS);
    expect(app.store.agent("lead")!.status).not.toBe("waiting");
  });

  it("goes back to the builder, with what you said, when you send it back", async () => {
    const id = await qaRun(EPERM);
    await app.tools.answer(card()!.id, "The auth tests fail for another reason too");
    expect(app.store.task(id)!.status).toBe("in_progress");
    expect(app.store.agent("linus")!.taskId).toBe(id);
    expect(app.store.task(id)!.qa!.notes).toMatch(/The human: The auth tests fail for another reason too/);
  });

  it("closes the card when the task is marked done meanwhile", async () => {
    const id = await qaRun(EPERM);
    await app.tools.markDone(id);
    expect(card()!.dismissed).toBe(true);
  });

  it("still goes back to the builder when QA found a failure, the output has no EPERM, or there's no sandbox", async () => {
    for (const [output, result, sandbox] of [
      [EPERM, "fail", true],
      ["✗ invites › twice", "pass", true],
      [EPERM, "pass", false],
    ] as const) {
      const id = await qaRun(output, result, sandbox);
      expect(app.store.task(id)!.status).toBe("in_progress");
      expect(card()).toBeUndefined();
      app.close();
    }
    app = await demoApp(); // afterEach closes it
  });
});
