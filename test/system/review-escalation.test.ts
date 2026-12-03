// When a check and its builder can't settle it, the human decides. The gate
// benchmark found two ways a team gets stuck until it times out: a reviewer
// who keeps asking for one more change, and an auditor who blocks a task on a
// problem the task never touched. Both become one question with one-click
// answers, and the task waits in its checks until it's answered.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../../src/server/app.js";
import { ESCALATION_FOLLOW_UP, ESCALATION_SEND_BACK, ESCALATION_SHIP, MAX_SEND_BACKS } from "../../src/server/core/escalation.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import type { ReviewFinding } from "../../src/shared/types.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
let mail: { to: string; from: string; text: string; wake: boolean }[];
beforeEach(async () => {
  app = await demoApp({ checkers: ["qa", "reviewer"] }); // Ada builds, Margaret tests, Edsger reviews
  ws = app.workspace as MemoryWorkspace;
  mail = [];
  const notify = app.orchestrator.notify.bind(app.orchestrator);
  vi.spyOn(app.orchestrator, "notify").mockImplementation((to, from, text, messageId, options) => {
    mail.push({ to, from, text, wake: options?.wake !== false });
    notify(to, from, text, messageId, options);
  });
});
afterEach(() => app.close());

const spec = { description: "Context.", goal: "Search shows what you typed", acceptance: ["It shows the query"], risk: "low" as const };
const handoff = { title: "Add search", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "search.test.ts" }] };
const heading: ReviewFinding = { severity: "required", axis: "readability", file: "src/search.ts", issue: "The heading isn't trimmed.", fix: "Trim it." };
const invoices: ReviewFinding = {
  severity: "critical",
  axis: "security",
  file: "src/invoices.ts",
  issue: "Invoices are served to anyone.",
  fix: "Check the session first.",
  outsideTask: true,
};
const changes = (findings: ReviewFinding[]) => ({ verdict: "request_changes" as const, summary: "Not yet.", findings, doneWell: ["Small."] });
const approve = { verdict: "approve" as const, summary: "Good.", findings: [], doneWell: ["Small."] };

const submit = (review: ReturnType<typeof changes> | typeof approve) =>
  app.tools.submitReview("edsger", { taskId: app.store.agent("edsger")?.taskId ?? "task_none", ...review });
const task = () => app.store.tasks()[0]!;
const card = () => app.store.snapshot().actionItems.find((i) => i.escalation && i.answer === null && !i.dismissed);

/** Builds the task and passes QA: it's with Edsger. */
async function toReview() {
  if (!task()) {
    await app.tools.createTask("lead", { ...spec, title: "Add search" });
    await app.tools.assignTask("lead", { taskId: task().id, workerName: "Ada" });
  }
  ws.commit(task().branch!, "Work on search", ["src/search.ts"]);
  await app.tools.openPullRequest("ada", handoff);
  await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
  await app.tools.whenTestsDone();
  expect(app.store.agent("edsger")!.taskId).toBe(task().id);
}

/** Edsger asks for changes `rounds` times in a row; Ada pushes a fix after each one that comes back. */
async function rounds(count: number) {
  for (let i = 0; i < count; i++) {
    await toReview();
    await submit(changes([heading]));
  }
}

describe("a check that keeps asking for changes", () => {
  it(`sends the task back ${MAX_SEND_BACKS} times, then asks you instead of a third round`, async () => {
    await rounds(MAX_SEND_BACKS);
    expect(task()).toMatchObject({ status: "in_progress", note: "Fixing what Edsger asked for" });
    expect(card()).toBeUndefined();

    await toReview();
    await expect(submit(changes([heading]))).resolves.toMatch(/That's 3 rounds of changes, so the human decides what happens next/);
    expect(task()).toMatchObject({ status: "checks", note: "Waiting for you: Edsger and Ada disagree" });
    expect(task().checks!.find((c) => c.gate === "review")).toMatchObject({ status: "failed", note: "Waiting for you: Edsger and Ada disagree" });
    expect(app.store.agent("ada")!.taskId).toBeNull(); // not handed back
    expect(card()).toMatchObject({
      agentId: "edsger",
      escalation: { taskId: task().id, gate: "review" },
      options: [{ label: ESCALATION_SHIP }, { label: ESCALATION_SEND_BACK }, { label: ESCALATION_FOLLOW_UP }],
    });
    expect(card()!.question).toMatch(/^Edsger \(Review\) has asked Ada for changes to "Add search" 3 times/);
    expect(mail.at(-1)).toMatchObject({ to: "lead", wake: false }); // the lead hears, but needn't act
  });

  it("stays put while you decide: the next check doesn't hand it back", async () => {
    await rounds(MAX_SEND_BACKS + 1);
    await app.tools.reconcileChecks();
    await app.tools.afterTurn("ada");
    expect(task()).toMatchObject({ status: "checks", note: "Waiting for you: Edsger and Ada disagree" });
    expect(app.store.agent("ada")!.taskId).toBeNull();
  });

  it("Ship as is: the check passes and the task comes to you", async () => {
    await rounds(MAX_SEND_BACKS + 1);
    await app.tools.answer(card()!.id, ESCALATION_SHIP);
    expect(task()).toMatchObject({ status: "review", note: "Passed QA and Review: ready for you" });
    expect(task().checks!.find((c) => c.gate === "review")).toEqual({ gate: "review", status: "passed", note: "You passed it as it is" });
    expect(card()).toBeUndefined();
  });

  it("Make it a follow-up: the check passes, and the lead is asked to write a task for what's left", async () => {
    await rounds(MAX_SEND_BACKS + 1);
    await app.tools.answer(card()!.id, ESCALATION_FOLLOW_UP);
    expect(task()).toMatchObject({ status: "review" });
    expect(task().checks!.find((c) => c.gate === "review")!.note).toBe("You passed it; the rest is a follow-up task");
    const toLead = mail.find((m) => m.to === "lead" && /follow-up/.test(m.text))!;
    expect(toLead).toMatchObject({ from: "human", wake: true });
    expect(toLead.text).toMatch(/wants a follow-up task for what Edsger \(Review\) found:\n- required · readability · src\/search.ts: The heading isn't trimmed/);
    expect(toLead.text).toMatch(/create_task/);
  });

  it("your own words send it back once more, with what you said", async () => {
    await rounds(MAX_SEND_BACKS + 1);
    await app.tools.answer(card()!.id, "Edsger is right, trim it");
    expect(task()).toMatchObject({ status: "in_progress", note: "Fixing what Edsger asked for" });
    expect(task().reviews!.review!.human).toEqual({ note: "Edsger is right, trim it" });
    const toAda = mail.filter((m) => m.to === "ada").at(-1)!;
    expect(toAda.text).toMatch(/The human looked at this and sent it back to you: fix all of it. They said: Edsger is right, trim it/);

    // Another request after that comes to you again, not to Ada.
    await toReview();
    await submit(changes([heading]));
    expect(card()!.question).toMatch(/4 times/);
  });

  it("can't be dismissed: the task waits on the answer", async () => {
    await rounds(MAX_SEND_BACKS + 1);
    expect(() => app.tools.dismiss(card()!.id)).toThrow(/The task waits on this one/);
  });

  it("closes the question if you merge the PR meanwhile", async () => {
    await rounds(MAX_SEND_BACKS + 1);
    const id = card()!.id;
    ws.merge(task().prUrl!);
    await app.tools.syncPullRequests();
    expect(task().status).toBe("done");
    expect(app.store.snapshot().actionItems.find((i) => i.id === id)).toMatchObject({ dismissed: true });
    await app.tools.answer(id, ESCALATION_SHIP).catch(() => undefined); // a late click changes nothing
    expect(task().status).toBe("done");
  });

  it("approving after a round or two never asks you", async () => {
    await rounds(MAX_SEND_BACKS);
    await toReview();
    await submit(approve);
    expect(task()).toMatchObject({ status: "review" });
    expect(card()).toBeUndefined();
  });
});

describe("problems outside the task", () => {
  it("asks you at once, instead of making the builder fix what the task never touched", async () => {
    await toReview();
    await expect(submit(changes([invoices]))).resolves.toMatch(/Everything blocking is outside this task, so the human decides/);
    expect(task()).toMatchObject({ status: "checks", note: "Waiting for you: Edsger found problems outside this task" });
    expect(card()!.question).toMatch(/found a problem in "Add search" that is outside this task, so it didn't go back to Ada/);
    expect(card()!.options!.find((o) => o.recommended)!.label).toBe(ESCALATION_FOLLOW_UP);
  });

  it("sends back the task's own problems, and tells the builder to leave the others alone", async () => {
    await toReview();
    await submit(changes([heading, invoices]));
    expect(task()).toMatchObject({ status: "in_progress" });
    expect(card()).toBeUndefined();
    const toAda = mail.filter((m) => m.to === "ada").at(-1)!.text;
    expect(toAda).toMatch(/Must fix:\n- required · readability · src\/search.ts/);
    expect(toAda).toMatch(/Outside this task \(don't fix these here; the human decides about them\):\n- critical · security · src\/invoices.ts/);
  });

  it("Send it back makes them the builder's to fix after all", async () => {
    await toReview();
    await submit(changes([invoices]));
    await app.tools.answer(card()!.id, ESCALATION_SEND_BACK);
    expect(task()).toMatchObject({ status: "in_progress" });
    expect(task().reviews!.review!.human).toEqual({});
    const toAda = mail.filter((m) => m.to === "ada").at(-1)!.text;
    expect(toAda).toMatch(/sent it back to you: fix all of it\.\n/);
    expect(toAda).toMatch(/Must fix:\n- critical · security · src\/invoices.ts/);
    expect(toAda).not.toMatch(/Outside this task/);
  });
});
