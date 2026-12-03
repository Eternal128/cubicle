// The QA tester, through the real tool host with the in-memory repo. Cubicle,
// not QA's word, decides: it checks what QA changed, runs the tests itself,
// and guards QA's tests from the builder.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
beforeEach(async () => {
  app = await demoApp({ checkers: ["qa"] }); // Ada, Linus, and Margaret on QA (the other checkers have their own tests)
  ws = app.workspace as MemoryWorkspace;
});
afterEach(() => app.close());

const spec = { description: "Context.", goal: "Theme switch", acceptance: ["It switches", "It remembers"], risk: "low" as const };
const handoff = {
  title: "Add theme switch",
  body: "Adds it.",
  tested: { commands: ["npm test"] },
  criteria: [
    { criterion: 1, met: true, evidence: "Header.tsx" },
    { criterion: 2, met: true, evidence: "theme.test.ts" },
  ],
};

/** A task built by Ada and handed to checks: QA has it. */
async function builtBy(worker: "Ada" | "Linus", title: string) {
  await app.tools.createTask("lead", { ...spec, title });
  const task = app.store.tasks().find((t) => t.title === title)!;
  await app.tools.assignTask("lead", { taskId: task.id, workerName: worker });
  const branch = app.store.task(task.id)!.branch!;
  ws.commit(branch, "Add theme switch", ["src/theme.ts"]);
  await app.tools.openPullRequest(worker.toLowerCase(), { ...handoff, title });
  return app.store.task(task.id)!;
}

describe("QA", () => {
  it("gets the branch, its own copy of it, and the spec with the builder's evidence", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    expect(task).toMatchObject({ status: "checks", note: "Margaret is testing it against the spec" });
    expect(app.store.agent("margaret")).toMatchObject({ taskId: task.id, branch: task.branch });
    expect(ws.desks.has("Ada")).toBe(false); // one copy of a branch at a time
    expect(ws.desks.get("Margaret")?.branch).toBe(task.branch);
    const brief = await app.tools.getMyTask("margaret");
    expect(brief).toMatch(/1\. It switches\n2\. It remembers/);
    expect(brief).toMatch(/The builder says:\n1\. met: Header.tsx/);
  });

  it("passes it on when Cubicle's own run agrees, and records the tests QA owns", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    ws.commit(task.branch!, "Add edge-case tests", ["src/theme.edge.test.ts"]);
    const reply = await app.tools.reportTests("margaret", { result: "pass", testsAdded: ["src/theme.edge.test.ts"], notes: "Edge cases." });
    // The demo stack has a build, so Cubicle builds first (see qa-build-first.test.ts).
    expect(reply).toBe("Cubicle is running `npm run build && npm test` now. You'll hear the result when it ends.");
    await app.tools.whenTestsDone();
    const after = app.store.task(task.id)!;
    expect(after.checks!.find((c) => c.gate === "qa")!.note).toMatch(/`npm run build && npm test` passed \(Cubicle built first.*\), 1 test file added/);
    expect(after).toMatchObject({ status: "review", qa: { passed: true, verified: true, command: "npm run build && npm test", exitCode: 0 } });
    expect(after.checks!.find((c) => c.gate === "qa")!.status).toBe("passed");
    expect(Object.keys(after.qaOwned!)).toEqual(["src/theme.edge.test.ts"]);
    expect(app.store.agent("margaret")!.taskId).toBeNull();
    expect(ws.desks.has("Margaret")).toBe(false);
  });

  it("goes by Cubicle's run, not QA's word", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    ws.nextRuns.set("Margaret", { exitCode: 1, output: "✗ theme › remembers after reload" });
    await app.tools.reportTests("margaret", { result: "pass", notes: "Looks fine." });
    await app.tools.whenTestsDone();
    const after = app.store.task(task.id)!;
    expect(after.qa).toMatchObject({ passed: false, exitCode: 1 });
    expect(after.status).toBe("in_progress"); // back to Ada
    expect(app.store.agent("ada")!.taskId).toBe(task.id);
  });

  it("sends failures back to the builder with what failed, and QA's tests can't be changed", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    ws.commit(task.branch!, "Add edge-case tests", ["src/theme.edge.test.ts"]);
    ws.nextRuns.set("Margaret", { exitCode: 1, output: "✗ an empty preference" });
    await app.tools.reportTests("margaret", {
      result: "fail",
      testsAdded: ["src/theme.edge.test.ts"],
      notes: "One edge case fails.",
      failures: [{ test: "theme.edge.test.ts › an empty preference", reason: "Throws instead of following the system setting." }],
    });
    await app.tools.whenTestsDone();
    expect(app.store.task(task.id)).toMatchObject({ status: "in_progress", note: "Fixing what Margaret found" });
    expect(app.store.snapshot().messages.filter((m) => m.from === "ada").map((m) => m.text)).toEqual(['Opened PR #1 for "Add theme switch".']);

    // Ada "fixes" it by editing QA's test: refused, with the diff.
    ws.commit(task.branch!, "Loosen the test", ["src/theme.edge.test.ts"]);
    await expect(app.tools.openPullRequest("ada", handoff)).rejects.toThrow(
      /These tests belong to Margaret, and this branch changes or deletes them:\n- src\/theme.edge.test.ts[\s\S]*fix the code instead/,
    );
  });

  it("says the PR was updated, not opened again, when the builder pushes a fix", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    ws.nextRuns.set("Margaret", { exitCode: 1, output: "✗" });
    await app.tools.reportTests("margaret", { result: "fail", notes: "x", failures: [{ test: "t", reason: "r" }] });
    await app.tools.whenTestsDone();
    ws.commit(task.branch!, "Fix it", ["src/theme.ts"]);
    expect(await app.tools.openPullRequest("ada", handoff)).toMatch(/^Updated PR #1: .*going through its checks/);
    expect(app.store.snapshot().messages.at(-1)!.text).toBe('Updated PR #1 for "Add theme switch".');
  });

  it("frees QA and says so when you merge before QA finishes", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    ws.merge(task.prUrl!);
    await app.tools.syncPullRequests();
    expect(app.store.task(task.id)).toMatchObject({ status: "done" });
    expect(app.store.task(task.id)!.checks![0]).toEqual({ gate: "qa", status: "skipped", note: "You merged it before this check finished" });
    expect(app.store.agent("margaret")!.taskId).toBeNull();
  });

  it("tells you where the builder's uncommitted work went when QA takes the branch", async () => {
    ws.dirty.set("Ada", ["src/theme.ts"]);
    const task = await builtBy("Ada", "Add theme switch");
    expect(ws.desks.has("Ada")).toBe(false);
    const told = app.store.snapshot().messages.filter((m) => m.from === "Cubicle" && m.to === "human").map((m) => m.text);
    expect(told).toContain(`Ada left 1 uncommitted files on ${task.branch}. Cubicle saved them before clearing the desk.`);
  });

  it("only lets QA change test files", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    ws.commit(task.branch!, "Fix it myself", ["src/theme.ts", "src/theme.edge.test.ts"]);
    await expect(app.tools.reportTests("margaret", { result: "pass", notes: "Fixed." })).rejects.toThrow(/QA only changes test files. These aren't tests:\n- src\/theme.ts/);
    await expect(app.tools.reportTests("margaret", { result: "fail", notes: "Bad." })).rejects.toThrow(/needs failures/);
  });

  it("won't push QA's tests if they add a secret", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    ws.commit(task.branch!, "Add edge-case tests", ["src/theme.edge.test.ts"]);
    const key = ["sk-ant-", "api03-", "Zq9".repeat(10)].join(""); // built at runtime: this file never holds a whole key
    ws.historyPatches.set(task.branch!, `+++ b/src/theme.edge.test.ts\n@@ -0,0 +1,1 @@\n+const apiKey = "${key}";`);
    await expect(app.tools.reportTests("margaret", { result: "pass", testsAdded: ["src/theme.edge.test.ts"], notes: "Edge cases." })).rejects.toThrow(
      /^This branch adds what looks like a secret: an Anthropic API key in src\/theme\.edge\.test\.ts line 1\./,
    );
  });

  it("says when it couldn't check QA's result itself", async () => {
    app.store.setStack(null); // no test command detected
    const task = await builtBy("Ada", "Add theme switch");
    await app.tools.reportTests("margaret", { result: "pass", notes: "Manual check." });
    expect(app.store.task(task.id)!.qa).toMatchObject({ passed: true, verified: false, command: null });
  });

  it("takes one task at a time; the next waits, then follows", async () => {
    const first = await builtBy("Ada", "Add theme switch");
    const second = await builtBy("Linus", "Add a footer");
    expect(app.store.task(second.id)).toMatchObject({ status: "checks", note: "Waiting for Margaret (QA)" });
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await app.tools.whenTestsDone();
    expect(app.store.task(first.id)!.status).toBe("review");
    expect(app.store.agent("margaret")!.taskId).toBe(second.id);
  });
});

describe("the demo team with QA", () => {
  it("finds the weekend bug in the shipping estimate, and the builder fixes it before it reaches you", async () => {
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await orchestrator.whenIdle();
    tools.answer(store.snapshot().actionItems.find((i) => i.answer === null)!.id, "Business days");
    await orchestrator.whenIdle();
    const shipping = store.tasks().find((t) => t.title === "Show a shipping estimate at checkout")!;
    expect(shipping.status).toBe("review");
    expect(shipping.qa).toMatchObject({ passed: true });
    const linus = store.snapshot().log.filter((l) => l.agentId === "linus").map((l) => l.text);
    expect(linus).toContain("Good catch from QA. Fixing it, and leaving their test alone.");
    expect(store.tasks().every((t) => t.status === "review" && t.checks?.[0]?.status === "passed")).toBe(true);
  });

  it("doesn't drop work handed to an agent in the middle of its turn (paced like the real demo)", async () => {
    await app.close();
    app = await demoApp({ stepMs: 3 });
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await vi.waitFor(() => expect(store.snapshot().actionItems.some((i) => i.answer === null)).toBe(true), { timeout: 10_000, interval: 10 });
    tools.answer(store.snapshot().actionItems.find((i) => i.answer === null)!.id, "Business days");
    await vi.waitFor(() => expect(store.tasks().map((t) => t.status)).toEqual(["review", "review", "review"]), { timeout: 20_000, interval: 20 });
    expect(store.qa()!.taskId).toBeNull();
  }, 30_000);

  it("removes QA's desk only after their turn ends, then hands the next check a new one", async () => {
    const { store, tools, orchestrator } = app;
    const log: string[] = [];
    const remove = ws.removeDesk.bind(ws);
    const create = ws.createDesk.bind(ws);
    ws.removeDesk = async (name) => {
      if (name === "Margaret") log.push("removeDesk");
      return remove(name);
    };
    ws.createDesk = async (name, branch, from) => {
      if (name === "Margaret") log.push("createDesk");
      return create(name, branch, from);
    };
    const report = tools.reportTests.bind(tools);
    tools.reportTests = async (agentId, input) => {
      const reply = await report(agentId, input);
      if (agentId === "margaret") log.push("report_tests");
      return reply;
    };
    const after = tools.afterTurn.bind(tools);
    tools.afterTurn = async (agentId) => {
      if (agentId === "margaret") log.push("turnEnded");
      return after(agentId);
    };

    orchestrator.start();
    tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await orchestrator.whenIdle();
    tools.answer(store.snapshot().actionItems.find((i) => i.answer === null)!.id, "Business days");
    await orchestrator.whenIdle();

    // Every report is followed by the end of the turn, then the desk going, and only then the next check's desk.
    const reports = log.flatMap((e, i) => (e === "report_tests" ? [i] : []));
    expect(reports.length).toBeGreaterThan(1);
    for (const at of reports) {
      const tail = log.slice(at, reports.find((r) => r > at) ?? log.length);
      expect(tail.slice(0, 3)).toEqual(["report_tests", "turnEnded", "removeDesk"]);
      // A later createDesk (the next check) never comes before the turn's end.
      expect(tail.indexOf("createDesk") === -1 || tail.indexOf("createDesk") > tail.indexOf("turnEnded")).toBe(true);
    }
    expect(ws.desks.has("Margaret")).toBe(false);
  });

  it("tells you, and doesn't swallow it, when a checker's desk can't be removed", async () => {
    await builtBy("Ada", "Add theme switch");
    ws.removeDesk = async (name) => {
      if (name === "Margaret") throw new Error("git worktree remove failed.");
      return null;
    };
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await app.tools.whenTestsDone();
    expect(app.store.agent("margaret")!.taskId).toBeNull();
    const told = app.store.snapshot().messages.filter((m) => m.to === "human").map((m) => m.text);
    expect(told).toContain("Couldn't clear Margaret's desk: git worktree remove failed. It's in .cubicle/desks/margaret.");
  });

  // ---- found in review ----

  it("won't record a result while QA has uncommitted changes (they'd be tested, then thrown away)", async () => {
    await builtBy("Ada", "Add theme switch");
    ws.dirty.set("Margaret", ["src/theme.ts"]);
    await expect(app.tools.reportTests("margaret", { result: "pass", notes: "Fine." })).rejects.toThrow(/Commit your tests first[\s\S]*src\/theme\.ts/);
  });

  it("frees QA when the PR is closed, or the task is marked done, mid-check", async () => {
    const closed = await builtBy("Ada", "Add theme switch");
    ws.pullRequests.get(closed.prUrl!)!.state = "closed";
    await app.tools.syncPullRequests();
    expect(app.store.task(closed.id)).toMatchObject({ status: "assigned" });
    expect(app.store.task(closed.id)!.checks![0]).toMatchObject({ status: "skipped", note: "The PR was closed before this check finished" });
    expect(app.store.agent("margaret")!.taskId).toBeNull();

    const done = await builtBy("Linus", "Add dark mode");
    expect(app.store.agent("margaret")!.taskId).toBe(done.id);
    await app.tools.markDone(done.id);
    expect(app.store.task(done.id)!.checks![0]).toMatchObject({ status: "skipped", note: "Marked done before this check finished" });
    expect(app.store.agent("margaret")!.taskId).toBeNull();
  });

  it("records nothing, and opens no new PR, if the PR was merged while the tests ran", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    const prs = ws.pullRequests.size;
    ws.runInDesk = async () => {
      ws.merge(task.prUrl!);
      await app.tools.syncPullRequests();
      return { exitCode: 0, output: "ok" };
    };
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await app.tools.whenTestsDone();
    expect(app.store.task(task.id)).toMatchObject({ status: "done" });
    expect(app.store.task(task.id)!.qa).toBeUndefined();
    expect(ws.pullRequests.size).toBe(prs);
    expect(app.store.agent("margaret")!.taskId).toBeNull(); // QA is freed once the run ends
    expect(ws.desks.has("Margaret")).toBe(false);
  });

  it("skips a waiting QA check once nobody is hired for QA", async () => {
    app.store.updateAgent("margaret", { paused: true });
    const task = await builtBy("Ada", "Add theme switch");
    expect(app.store.task(task.id)!.note).toMatch(/Waiting for Margaret/);
    app.store.replaceWorkers(app.store.workers(), []); // let QA go
    await app.tools.reconcileChecks();
    expect(app.store.task(task.id)).toMatchObject({ status: "review" });
    expect(app.store.task(task.id)!.checks![0]).toMatchObject({ status: "skipped", note: "Nobody is hired for QA any more" });
  });

  it("lets QA's ownership follow a clean merge of the base branch", async () => {
    const task = await builtBy("Ada", "Add theme switch");
    ws.commit(task.branch!, "QA: edge cases", ["src/theme.edge.test.ts"]);
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine.", testsAdded: ["src/theme.edge.test.ts"] });
    await app.tools.whenTestsDone();
    expect(app.store.task(task.id)).toMatchObject({ status: "review" });
    // main changed QA's file too; Cubicle merges main in cleanly when GitHub reports a conflict.
    ws.setHealth(task.prUrl!, { conflicts: true });
    ws.mergeBase = async () => {
      ws.commit(task.branch!, "Merge the base branch", ["src/theme.edge.test.ts"]);
      return { conflicts: [] };
    };
    await app.tools.syncPullRequests();
    // The builder pushes again: QA's file changed only through the merge, so it isn't refused.
    await expect(app.tools.openPullRequest("ada", { ...handoff, title: "Add theme switch" })).resolves.toMatch(/PR #/);
  });
});

