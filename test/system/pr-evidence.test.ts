// The checks' evidence on every PR, through the real tool host with the
// in-memory repo: one comment, posted when a task passes its checks and kept
// up to date, never sent back to an agent; on the task when there's no PR.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { App } from "../../src/server/app.js";
import { EVIDENCE_MARKER } from "../../src/server/core/evidence.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import { ScriptedRuntime } from "../../src/server/runtime/scripted.js";
import type { AgentEvent } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import type { ReviewFinding } from "../../src/shared/types.js";
import { demoApp } from "../helpers.js";

let app: App | null = null;
afterEach(() => {
  vi.restoreAllMocks();
  return app?.close();
});

const spec = { description: "Context.", goal: "Prices read the same everywhere", acceptance: ["It formats", "It rounds"], risk: "low" as const };
const handoff = {
  title: "Add a price formatter",
  body: "Adds it.",
  tested: { commands: ["npm test"] },
  criteria: [
    { criterion: 1, met: true, evidence: "price.ts" },
    { criterion: 2, met: true, evidence: "price.test.ts" },
  ],
};
const required: ReviewFinding = { severity: "required", axis: "correctness", file: "src/price.ts", line: 3, issue: "Rounds down.", fix: "Round half up." };
const nit: ReviewFinding = { severity: "nit", axis: "readability", file: "src/price.ts", issue: "`p` could be `price`." };

/** The evidence comments on a PR in the pretend GitHub. */
const evidenceOn = (ws: MemoryWorkspace, url: string) => ws.pullRequests.get(url)!.feedback.filter((f) => f.body.includes(EVIDENCE_MARKER));

describe("the checks' evidence on the PR", () => {
  it("is posted once when the task passes its checks, never goes back to an agent, and is edited in place after another round", async () => {
    app = await demoApp({ checkers: ["qa", "reviewer"] });
    const { tools, store } = app;
    const ws = app.workspace as MemoryWorkspace;
    await tools.createTask("lead", { ...spec, title: "Add a price formatter" });
    const task = store.tasks()[0]!;
    await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    ws.commit(store.task(task.id)!.branch!, "Add a price formatter", ["src/price.ts"]);
    await tools.openPullRequest("ada", handoff);
    const url = store.task(task.id)!.prUrl!;
    expect(evidenceOn(ws, url)).toEqual([]); // nothing until the checks are done

    ws.commit(task.branch ?? store.task(task.id)!.branch!, "Add edge tests", ["test/price.test.ts"]);
    await tools.reportTests("margaret", { result: "pass", testsAdded: ["test/price.test.ts"], notes: "Covered zero." });
    await tools.whenTestsDone();
    expect(evidenceOn(ws, url)).toEqual([]); // still in review by Edsger
    await tools.submitReview("edsger", { taskId: task.id, verdict: "request_changes", summary: "Close, one thing.", findings: [required, nit], doneWell: ["Clear."] });
    expect(evidenceOn(ws, url)).toEqual([]); // sent back: it hasn't passed

    // The fix, tested and approved: now it reaches you, with the evidence.
    ws.commit(store.task(task.id)!.branch!, "Round half up", ["src/price.ts"]);
    await tools.openPullRequest("ada", handoff);
    await tools.reportTests("margaret", { result: "pass", notes: "Still fine." });
    await tools.whenTestsDone();
    await tools.submitReview("edsger", { taskId: task.id, verdict: "approve", summary: "Does what the spec asks.", findings: [nit], doneWell: ["Small."] });
    expect(store.task(task.id)!.status).toBe("review");
    const [comment, ...more] = evidenceOn(ws, url);
    expect(more).toEqual([]);
    const evidence = store.task(task.id)!.evidence!;
    expect(comment!.body).toContain(evidence);
    expect(evidence).toContain("Goal: Prices read the same everywhere");
    expect(evidence).toContain("Risk: **low**.");
    expect(evidence).toContain("### QA: passed (Margaret)");
    expect(evidence).toMatch(/Cubicle ran `npm run build && npm test` itself: exit code 0\./);
    expect(evidence).toContain("### Review: passed (Edsger)");
    expect(evidence).toContain("Verdict: approved. Does what the spec asks.");
    expect(evidence).toContain("Findings: 1 nit.");
    expect(evidence).toContain("Not needed for this change: Security (low risk)");
    expect(evidence).toContain("### Cost");

    // The review-feedback loop skips it: the task stays with you, and Ada gets nothing new.
    const mail = app.orchestrator.pendingMail("ada");
    await tools.syncPullRequests();
    expect(store.task(task.id)).toMatchObject({ status: "review" });
    expect(app.orchestrator.pendingMail("ada")).toBe(mail);
    expect(store.task(task.id)!.reviewSeen).toContain(comment!.id); // seen, and passed over

    // A person's comment sends it back; after the next pass the same comment is edited, not a second one added.
    ws.addFeedback(url, { author: "sam", bot: false, kind: "comment", body: "Please also handle negative prices." });
    await tools.syncPullRequests();
    expect(store.task(task.id)!.status).toBe("in_progress");
    ws.commit(store.task(task.id)!.branch!, "Handle negative prices", ["src/price.ts"]);
    await tools.openPullRequest("ada", handoff);
    await tools.reportTests("margaret", { result: "pass", notes: "Negatives too." });
    await tools.whenTestsDone();
    await tools.submitReview("edsger", { taskId: task.id, verdict: "approve", summary: "Handles negatives now.", findings: [], doneWell: ["Tidy."] });
    const after = evidenceOn(ws, url);
    expect(after).toHaveLength(1);
    expect(after[0]!.id).toBe(comment!.id);
    expect(after[0]!.body).toContain("Verdict: approved. Handles negatives now.");
    expect(after[0]!.body).toContain("Findings: none.");
  });

  it("says so when a check was skipped because nobody is hired for it", async () => {
    app = await demoApp({ checkers: ["qa"] }); // no reviewer
    const { tools, store } = app;
    const ws = app.workspace as MemoryWorkspace;
    await tools.createTask("lead", { ...spec, title: "Add a price formatter" });
    const task = store.tasks()[0]!;
    await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    ws.commit(store.task(task.id)!.branch!, "Add a price formatter", ["src/price.ts"]);
    await tools.openPullRequest("ada", handoff);
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    expect(store.task(task.id)!.status).toBe("review");
    const [comment] = evidenceOn(ws, store.task(task.id)!.prUrl!);
    expect(comment!.body).toContain("### Review: skipped\nNobody is hired for review.");
  });

  it("stays on the task when there's no GitHub remote: nothing is posted", async () => {
    const ws = new MemoryWorkspace(undefined, undefined, { hasRemote: false });
    const store = Store.load(initialState(ws.repoName, 1, true, undefined, { qa: { enabled: true, name: "Margaret" } }), null);
    const tools = new ToolHost(store, ws, () => undefined, { testCommand: () => "npm test" });
    await tools.createTask("lead", { ...spec, title: "Add a price formatter" });
    const task = store.tasks()[0]!;
    const worker = store.workers()[0]!;
    await tools.assignTask("lead", { taskId: task.id, workerName: worker.name });
    ws.commit(store.task(task.id)!.branch!, "Add a price formatter", ["src/price.ts"]);
    await tools.openPullRequest(worker.id, handoff);
    await tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await tools.whenTestsDone();
    const done = store.task(task.id)!;
    expect(done).toMatchObject({ status: "review", prUrl: null });
    expect(done.evidence).toContain("## What Cubicle checked");
    expect(done.evidence).toContain("Cubicle ran `npm test` itself: exit code 0.");
    expect(done.evidence).not.toContain(EVIDENCE_MARKER); // the markers are for GitHub only
    expect(ws.pullRequests.size).toBe(0);
  });
});

describe("what each task cost, on its PR", () => {
  it("counts every builder and checker turn toward the task it held, and the PR shows it, the last check's turn included", async () => {
    app = await demoApp();
    const { store, tools, orchestrator } = app;
    const ws = app.workspace as MemoryWorkspace;
    orchestrator.start();
    tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await orchestrator.whenIdle();
    tools.answer(store.snapshot().actionItems.find((i) => i.answer === null)!.id, "Business days");
    await orchestrator.whenIdle();
    expect(store.tasks().every((t) => t.status === "review")).toBe(true);

    for (const task of store.tasks()) {
      expect(task.costUsd, task.title).toBeGreaterThan(0);
      expect(task.costByRole?.worker, task.title).toBeGreaterThan(0);
      expect(task.costByRole?.qa, task.title).toBeGreaterThan(0);
      expect(task.costByRole?.reviewer, task.title).toBeGreaterThan(0);
      const split = Object.values(task.costByRole ?? {}).reduce((sum, n) => sum + n, 0);
      expect(split, task.title).toBeCloseTo(task.costUsd!, 4);
      // The PR's one comment has the final figure: the reviewer's turn ended after the task moved on.
      const comments = evidenceOn(ws, task.prUrl!);
      expect(comments, task.title).toHaveLength(1);
      expect(comments[0]!.body).toContain(`$${task.costUsd!.toFixed(2)} in all: builder $${task.costByRole!.worker!.toFixed(2)}`);
      expect(comments[0]!.body).toContain(task.evidence!);
    }
    // Every builder's and checker's dollar lands on a task; only the lead's planning is left over.
    const team = store.agents().filter((a) => a.role !== "lead").reduce((sum, a) => sum + a.costUsd, 0);
    const onTasks = store.tasks().reduce((sum, t) => sum + (t.costUsd ?? 0), 0);
    expect(onTasks).toBeCloseTo(team, 4);
  });
});

describe("what a task cost, when its turns have no price", () => {
  it("says the cost is unknown on the task and its PR, never $0", async () => {
    // Every turn ends as a Codex turn does: tokens, no price.
    const runTurn = ScriptedRuntime.prototype.runTurn;
    vi.spyOn(ScriptedRuntime.prototype, "runTurn").mockImplementation(async function* (this: ScriptedRuntime, request) {
      for await (const event of runTurn.call(this, request) as AsyncIterable<AgentEvent>) {
        yield event.type === "done" ? { ...event, costUsd: null, sessionTotal: true as const } : event;
      }
    });
    app = await demoApp({ checkers: ["qa", "reviewer"] });
    const { store, tools, orchestrator } = app;
    const ws = app.workspace as MemoryWorkspace;
    orchestrator.start();
    tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await orchestrator.whenIdle();
    for (const item of store.snapshot().actionItems.filter((i) => i.answer === null)) tools.answer(item.id, item.options?.[0]?.label ?? "Yes");
    await orchestrator.whenIdle();
    expect(store.tasks().length).toBeGreaterThan(0);

    for (const task of store.tasks()) {
      expect(task.costUnknown, task.title).toBe(true);
      expect(task.turns, task.title).toBeGreaterThan(0);
      expect(task.costByRole, task.title).toBeUndefined();
      if (task.status !== "review") continue;
      const [comment] = evidenceOn(ws, task.prUrl!);
      expect(comment!.body).toContain("this task ran on Codex, which reports tokens, not a price.");
      expect(comment!.body).not.toContain("$0.00");
    }
    expect(store.tasks().some((t) => t.status === "review")).toBe(true);
  });
});
