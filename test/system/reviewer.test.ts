// The code reviewer, through the real tool host with the in-memory repo.
// The reviewer reads and judges; Cubicle checks the verdict matches the
// findings, that the review changed nothing, and moves the task on or back.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { applySettings, currentSettings } from "../../src/server/core/settings.js";
import { configSchema } from "../../src/shared/schemas.js";
import type { ReviewFinding } from "../../src/shared/types.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
beforeEach(async () => {
  app = await demoApp({ checkers: ["qa", "reviewer"] }); // Ada, Linus, Margaret on QA, Edsger reviewing (the auditors have their own tests)
  ws = app.workspace as MemoryWorkspace;
});
afterEach(() => app.close());

const spec = { description: "Context.", goal: "Prices read the same everywhere", acceptance: ["It switches", "It remembers"], risk: "low" as const };
const handoff = {
  title: "Add a price formatter",
  body: "Adds it.",
  tested: { commands: ["npm test"] },
  criteria: [
    { criterion: 1, met: true, evidence: "Header.tsx" },
    { criterion: 2, met: true, evidence: "theme.test.ts" },
  ],
};
const required: ReviewFinding = {
  severity: "required",
  axis: "correctness",
  file: "src/theme.ts",
  line: 3,
  issue: "The choice isn't saved, so a reload forgets it.",
  fix: "Write it to localStorage when it changes.",
};
const nit: ReviewFinding = { severity: "nit", axis: "readability", file: "src/theme.ts", issue: "`t` could be `theme`." };
const approve = { verdict: "approve" as const, summary: "Does what the spec asks.", findings: [nit], doneWell: ["Small and focused."] };
const requestChanges = { verdict: "request_changes" as const, summary: "Close, one thing.", findings: [required, nit], doneWell: ["Clear names."] };

/** Edsger submits a review of the task he holds now. */
const submit = (review: Omit<Parameters<App["tools"]["submitReview"]>[1], "taskId">) =>
  app.tools.submitReview("edsger", { taskId: app.store.agent("edsger")?.taskId ?? "task_none", ...review });

/** A task built and handed to checks, with QA's pass done: the reviewer has it. */
async function reviewing(worker: "Ada" | "Linus" = "Ada", title = "Add a price formatter") {
  await app.tools.createTask("lead", { ...spec, title });
  const task = app.store.tasks().find((t) => t.title === title)!;
  await app.tools.assignTask("lead", { taskId: task.id, workerName: worker });
  const branch = app.store.task(task.id)!.branch!;
  ws.commit(branch, "Add a price formatter", ["src/theme.ts"]);
  await app.tools.openPullRequest(worker.toLowerCase(), { ...handoff, title });
  if (app.store.agent("margaret")!.taskId === task.id) await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
  await app.tools.whenTestsDone();
  return app.store.task(task.id)!;
}

describe("the reviewer", () => {
  it("gets a task once QA passes it: its own copy of the branch, the spec, the evidence and the diff", async () => {
    const task = await reviewing();
    expect(task).toMatchObject({ status: "checks", note: "Edsger is reviewing the code", reviewStart: `${task.branch}@1` });
    expect(task.checks).toEqual([
      { gate: "qa", status: "passed", note: "`npm run build && npm test` passed (Cubicle built first with `npm run build`, then ran `npm test`)" },
      { gate: "review", status: "running", note: "Edsger is reviewing it" },
    ]);
    expect(app.store.agent("edsger")).toMatchObject({ taskId: task.id, branch: task.branch });
    expect(ws.desks.get("Edsger")?.branch).toBe(task.branch);
    expect(ws.desks.has("Margaret")).toBe(false); // one copy of a branch at a time
    const brief = await app.tools.getMyTask("edsger");
    expect(brief).toMatch(/Review task_\w+: "Add a price formatter"/);
    expect(brief).toContain("1. It switches");
    expect(brief).toContain("2. met: theme.test.ts");
    expect(brief).toMatch(/QA: passed \(Cubicle ran npm run build && npm test, exit 0\)/);
    expect(brief).toContain("diff --git a/src/theme.ts b/src/theme.ts");
  });

  it("passes an approved task on to you, with the suggestions on the card", async () => {
    const task = await reviewing();
    await expect(submit(approve)).resolves.toBe("Recorded. Approved, 1 suggestion. The task moves on.");
    const after = app.store.task(task.id)!;
    expect(after).toMatchObject({ status: "review", note: "Passed QA and Review: ready for you" });
    expect(after.reviews?.review).toMatchObject({ approved: true, findings: [nit], doneWell: ["Small and focused."], commit: `${task.branch}@1`, changesAsked: 0 });
    expect(after.checks![1]).toEqual({ gate: "review", status: "passed", note: "Approved, 1 suggestion" });
    expect(app.store.agent("edsger")).toMatchObject({ taskId: null, branch: null });
    expect(ws.desks.has("Edsger")).toBe(false);
  });

  it("sends changes back to the builder, then reviews the fix after QA has tested it again", async () => {
    const task = await reviewing();
    await expect(submit(requestChanges)).resolves.toMatch(/Changes requested: 1 to fix, 1 suggestion. It goes back to the builder/);
    expect(app.store.task(task.id)).toMatchObject({ status: "in_progress", note: "Fixing what Edsger asked for" });
    expect(app.store.agent("ada")).toMatchObject({ taskId: task.id, branch: task.branch });
    expect(app.orchestrator.pendingMail("ada")).toBeGreaterThan(0); // the findings are in Ada's inbox

    // The fix goes through QA again, then back to the reviewer, who sees what they asked for.
    ws.commit(task.branch!, "Save the theme", ["src/theme.ts"]);
    await app.tools.openPullRequest("ada", handoff);
    expect(app.store.task(task.id)!.checks!.map((c) => c.status)).toEqual(["running", "pending"]);
    await app.tools.reportTests("margaret", { result: "pass", notes: "Still fine." });
    await app.tools.whenTestsDone();
    const again = await app.tools.getMyTask("edsger");
    expect(again).toMatch(/You asked for these changes last time. Check each one is fixed:\n- required · correctness · src\/theme.ts:3/);
    await submit(approve);
    expect(app.store.task(task.id)).toMatchObject({ status: "review", reviews: { review: { approved: true, changesAsked: 1 } } });
  });

  it("refuses a verdict that doesn't match the findings", async () => {
    await reviewing();
    await expect(submit({ ...approve, findings: [required] })).rejects.toThrow(/can't approve with a required finding open/);
    await expect(submit({ ...requestChanges, findings: [nit] })).rejects.toThrow(/needs at least one critical or required finding/);
    await expect(submit({ ...requestChanges, findings: [{ ...required, fix: undefined }] })).rejects.toThrow(/Say how to fix/);
  });

  it("refuses findings on files that aren't there", async () => {
    ws.files.set("src/theme.ts", "export {}"); // the pretend repo now knows its files exactly
    await reviewing();
    await expect(submit({ ...requestChanges, findings: [{ ...required, file: "src/nowhere.ts" }] })).rejects.toThrow(
      /These files aren't on the branch: src\/nowhere.ts/,
    );
  });

  it("refuses a review that changed the code it reviewed", async () => {
    const task = await reviewing();
    ws.dirty.set("Edsger", ["src/theme.ts"]);
    await expect(submit(approve)).rejects.toThrow(/A reviewer doesn't change code, and these files changed in your copy: src\/theme.ts/);
    expect(app.store.task(task.id)!.checks![1]!.status).toBe("running");
  });

  it("has the reviewer look again when someone pushes to the PR mid-review, instead of getting stuck", async () => {
    const task = await reviewing();
    ws.commit(task.branch!, "Apply a suggestion on GitHub", ["src/theme.ts"]); // what catching up with origin brings in
    await expect(submit(approve)).rejects.toThrow(/The branch moved on while you reviewed it[\s\S]*Review task_\w+: "Add a price formatter"[\s\S]*diff --git/);
    expect(app.store.task(task.id)).toMatchObject({ status: "checks", reviewStart: `${task.branch}@2` });
    await expect(submit(approve)).resolves.toMatch(/Approved/); // the second look is of the new head
    expect(app.store.task(task.id)).toMatchObject({ status: "review", reviews: { review: { commit: `${task.branch}@2` } } });
  });

  it("never records a verdict on a task the reviewer no longer holds", async () => {
    const first = await reviewing("Ada", "Add a price formatter");
    const second = await reviewing("Linus", "Add a footer");
    await app.tools.markDone(first.id); // merged mid-review: Edsger is freed and gets the footer
    expect(app.store.task(first.id)!.checks![1]).toEqual({ gate: "review", status: "skipped", note: "Marked done before this check finished" });
    expect(app.store.agent("edsger")!.taskId).toBe(second.id);
    // The old turn finishes and reports on the first task: refused, and the footer is untouched.
    await expect(app.tools.submitReview("edsger", { taskId: first.id, ...approve })).rejects.toThrow(
      new RegExp(`not reviewing ${first.id} any more \\(it's done\\), so nothing was recorded. You're reviewing ${second.id} now`),
    );
    expect(app.store.task(second.id)).toMatchObject({ status: "checks" });
    expect(app.store.task(second.id)!.reviews?.review).toBeUndefined();
  });

  it("is freed, and the check skipped, when the PR is closed mid-review", async () => {
    const task = await reviewing();
    ws.pullRequests.get(task.prUrl!)!.state = "closed";
    await app.tools.syncPullRequests();
    expect(app.store.task(task.id)).toMatchObject({ status: "assigned" });
    expect(app.store.task(task.id)!.checks![1]).toEqual({ gate: "review", status: "skipped", note: "The PR was closed before this check finished" });
    expect(app.store.agent("edsger")).toMatchObject({ taskId: null, branch: null });
    await expect(app.tools.submitReview("edsger", { taskId: task.id, ...approve })).rejects.toThrow(/not reviewing/);
  });

  it("reviews only what QA has passed: a QA failure goes back first, then the fix is tested and reviewed", async () => {
    await app.tools.createTask("lead", { ...spec, title: "Add a price formatter" });
    const task = app.store.tasks()[0]!;
    await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    ws.commit(task.branch!, "Add a price formatter", ["src/theme.ts"]);
    await app.tools.openPullRequest("ada", handoff);
    ws.nextRuns.set("Margaret", { exitCode: 1, output: "1 failed" });
    await app.tools.reportTests("margaret", { result: "fail", notes: "Reload forgets it.", failures: [{ test: "theme.edge.test.ts", reason: "Forgets on reload" }] });
    await app.tools.whenTestsDone();
    expect(app.store.task(task.id)).toMatchObject({ status: "in_progress" });
    expect(app.store.agent("edsger")!.taskId).toBeNull(); // the reviewer never saw the failing build

    ws.commit(task.branch!, "Save the theme", ["src/theme.ts"]);
    await app.tools.openPullRequest("ada", handoff);
    expect(app.store.agent("edsger")!.taskId).toBeNull(); // still QA's turn
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fixed." });
    await app.tools.whenTestsDone();
    expect(app.store.agent("edsger")!.taskId).toBe(task.id);
    await submit(approve);
    expect(app.store.task(task.id)).toMatchObject({ status: "review", note: "Passed QA and Review: ready for you" });
  });

  it("is the only one who can submit a review, and only while reviewing", async () => {
    await expect(app.tools.submitReview("edsger", { taskId: "task_1", ...approve })).rejects.toThrow("You're not reviewing task_1 any more, so nothing was recorded.");
    await reviewing();
    await expect(app.tools.submitReview("ada", { taskId: "task_x", ...approve })).rejects.toThrow(/Only the reviewer or an auditor can do that/);
    await expect(app.tools.submitReview("margaret", { taskId: "task_x", ...approve })).rejects.toThrow(/Only the reviewer or an auditor can do that/);
  });

  it("reviews one task at a time; the next waits, then follows", async () => {
    const first = await reviewing("Ada", "Add a price formatter");
    const second = await reviewing("Linus", "Add a footer");
    expect(app.store.task(second.id)).toMatchObject({ status: "checks", note: "Waiting for Edsger (Review)" });
    await submit(approve);
    expect(app.store.task(first.id)!.status).toBe("review");
    expect(app.store.agent("edsger")!.taskId).toBe(second.id);
  });

  it("is freed, and the check skipped, when you merge before the review finishes", async () => {
    const task = await reviewing();
    ws.merge(task.prUrl!);
    await app.tools.syncPullRequests();
    expect(app.store.task(task.id)).toMatchObject({ status: "done" });
    expect(app.store.task(task.id)!.checks![1]).toEqual({ gate: "review", status: "skipped", note: "You merged it before this check finished" });
    expect(app.store.agent("edsger")!.taskId).toBeNull();
  });
});

describe("hiring and letting go of the reviewer", () => {
  const deps = () => ({ store: app.store, orchestrator: app.orchestrator, runtime: { configure: () => undefined } as never, tools: app.tools });
  const config = () => configSchema.parse({ workers: 2, qa: { enabled: true }, reviewer: { enabled: true } });

  it("won't let the reviewer go in the middle of a review", async () => {
    await reviewing();
    const settings = currentSettings(app.store.agents(), config());
    expect(settings.reviewer).toEqual({ enabled: true, name: "Edsger" });
    expect(() => applySettings(deps(), { ...settings, reviewer: { ...settings.reviewer, enabled: false } }, config())).toThrow(
      /Edsger is reviewing "Add a price formatter". Let them finish before changing the code reviewer./,
    );
  });

  it("skips a waiting review once nobody is hired for it, and the task reaches you", async () => {
    app.store.updateAgent("edsger", { paused: true }); // paused: the task waits for them
    const task = await reviewing();
    expect(app.store.task(task.id)).toMatchObject({ status: "checks", note: "Waiting for Edsger (Review)" });
    const settings = currentSettings(app.store.agents(), config());
    applySettings(deps(), { ...settings, reviewer: { ...settings.reviewer, enabled: false } }, config());
    expect(app.store.reviewer()).toBeUndefined();
    await app.tools.reconcileChecks();
    expect(app.store.task(task.id)).toMatchObject({ status: "review", note: "Passed QA: ready for you" });
    expect(app.store.task(task.id)!.checks![1]).toEqual({ gate: "review", status: "skipped", note: "Nobody is hired for Review any more" });
  });
});

describe("the demo team with a reviewer", () => {
  it("asks for one change to the cart tests, and approves the fix before it reaches you", async () => {
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await orchestrator.whenIdle();
    tools.answer(store.snapshot().actionItems.find((i) => i.answer === null)!.id, "Business days");
    await orchestrator.whenIdle();
    expect(store.tasks().every((t) => t.status === "review" && t.checks?.every((c) => c.status === "passed" || c.status === "skipped"))).toBe(true);
    expect(store.tasks().every((t) => t.reviews?.review?.approved)).toBe(true);
    const log = store.snapshot().log;
    expect(log.some((l) => l.agentId === "edsger" && /One thing has to change: The rounding test rounds before it compares/.test(l.text))).toBe(true);
    const cart = store.tasks().find((t) => t.title === "Add tests for the cart total")!;
    expect(log.some((l) => l.agentId === cart.assigneeId && l.text === "Fair point from the review. Tightening it up.")).toBe(true);
  });
});
