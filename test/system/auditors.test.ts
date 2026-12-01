// The security, accessibility and performance auditors, through the real
// tool host with the in-memory repo: each task reaches the auditors it needs,
// in order, and each verdict is checked like the reviewer's.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
beforeEach(async () => {
  app = await demoApp(); // the demo team: every checker hired
  ws = app.workspace as MemoryWorkspace;
});
afterEach(() => app.close());

const handoff = (title: string) => ({ title, body: "Built it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "a test" }] });
const approve = { verdict: "approve" as const, summary: "Fine.", findings: [], doneWell: ["Small."] };

/** A task built by a worker and handed to its checks, with QA passed. */
async function built(title: string, worker: "Ada" | "Linus" = "Ada", acceptance = ["It works"], files: string[] = []) {
  await app.tools.createTask("lead", { title, description: "Context.", goal: title, acceptance, risk: "low" });
  const task = app.store.tasks().find((t) => t.title === title)!;
  await app.tools.assignTask("lead", { taskId: task.id, workerName: worker });
  const branch = app.store.task(task.id)!.branch!;
  ws.commit(branch, title, files.length > 0 ? files : ["src/app.ts"]);
  ws.branchChanges.set(branch, (files.length > 0 ? files : ["src/app.ts"]).map((path) => ({ status: "M", path })));
  await app.tools.openPullRequest(worker.toLowerCase(), handoff(title));
  await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
  return app.store.task(task.id)!;
}

const submit = (who: string, review: typeof approve | Record<string, unknown>) =>
  app.tools.submitReview(who, { taskId: app.store.agent(who)?.taskId ?? "task_none", ...(review as typeof approve) });

describe("the auditors", () => {
  it("take a high-risk UI task that could get slower in turn, then the reviewer, then it reaches you", async () => {
    const task = await built("Speed up the login form", "Ada", ["The sign in form loads faster"], ["src/auth/LoginForm.tsx"]);
    expect(app.store.task(task.id)!.checks!.map((c) => c.gate)).toEqual(["qa", "security", "accessibility", "performance", "review"]);
    for (const [who, label] of [["radia", "security"], ["vint", "accessibility"], ["donald", "performance"]] as const) {
      expect(app.store.agent(who)!.taskId).toBe(task.id);
      expect(await app.tools.getMyTask(who)).toMatch(new RegExp(`^Audit \\(${label}\\) ${task.id}`));
      await expect(submit(who, approve)).resolves.toBe("Recorded. Approved. The task moves on.");
    }
    expect(app.store.agent("edsger")!.taskId).toBe(task.id);
    expect(await app.tools.getMyTask("edsger")).toMatch(/Security: approved\. Fine\.[\s\S]*Accessibility: approved[\s\S]*Performance: approved/);
    await submit("edsger", approve);
    expect(app.store.task(task.id)).toMatchObject({ status: "review", note: "Passed QA, Security, Accessibility, Performance and Review: ready for you" });
  });

  it("send a task back with what must change; the fix is tested and audited again", async () => {
    const task = await built("Add a dark mode toggle");
    expect(app.store.agent("vint")!.taskId).toBe(task.id);
    const unnamed = { severity: "required", axis: "accessibility", file: "src/app.ts", line: 4, issue: "The switch has no name (WCAG 4.1.2).", fix: "Add aria-label." };
    await expect(submit("vint", { ...approve, verdict: "request_changes", findings: [unnamed] })).resolves.toMatch(/Changes requested: 1 to fix/);
    expect(app.store.task(task.id)).toMatchObject({ status: "in_progress", note: "Fixing what Vint asked for" });
    expect(app.store.agent("edsger")!.taskId).toBeNull(); // the reviewer never sees a build an auditor sent back

    ws.commit(task.branch!, "Name the switch", ["src/app.ts"]);
    await app.tools.openPullRequest("ada", handoff("Add a dark mode toggle"));
    await app.tools.reportTests("margaret", { result: "pass", notes: "Still fine." });
    expect(await app.tools.getMyTask("vint")).toMatch(/You asked for these changes last time[\s\S]*The switch has no name/);
    await submit("vint", approve);
    expect(app.store.task(task.id)!.reviews?.accessibility).toMatchObject({ approved: true, changesAsked: 1 });
  });

  it("hand changes to a busy builder the moment they're free, not at the next sync", async () => {
    const first = await built("Add a dark mode toggle", "Ada");
    // Ada starts another task before Vint's verdict comes in.
    await app.tools.createTask("lead", { title: "Write the changelog", description: "Context.", goal: "Notes", acceptance: ["It's written"], risk: "low" });
    const second = app.store.tasks().find((t) => t.title === "Write the changelog")!;
    await app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" });
    await submit("vint", { ...approve, verdict: "request_changes", findings: [{ severity: "critical", axis: "accessibility", file: "src/app.ts", issue: "Keyboard trap.", fix: "Let Escape close it." }] });
    expect(app.store.task(first.id)!.note).toBe("Accessibility changes waiting for Ada");

    ws.commit(app.store.task(second.id)!.branch!, "Write it", ["CHANGELOG.md"]);
    await app.tools.openPullRequest("ada", handoff("Write the changelog"));
    expect(app.store.task(first.id)).toMatchObject({ status: "in_progress", note: "Fixing what Vint asked for" });
    expect(app.store.agent("ada")!.taskId).toBe(first.id);
  });

  it("only take the tasks that need them", async () => {
    const plain = await built("Tidy the parser", "Linus", ["Same output"], ["src/parser.ts"]);
    expect(app.store.task(plain.id)!.checks!.map((c) => c.gate)).toEqual(["qa", "review"]);
    expect(app.store.agent("edsger")!.taskId).toBe(plain.id);
    for (const who of ["radia", "vint", "donald"]) expect(app.store.agent(who)!.taskId).toBeNull();
  });

  it("can't hand in another checker's verdict", async () => {
    const task = await built("Add a dark mode toggle");
    // Vint holds it; Donald has nothing.
    await expect(app.tools.submitReview("donald", { taskId: task.id, ...approve })).rejects.toThrow(/not reviewing .* any more|nothing was recorded/);
    expect(app.store.task(task.id)!.checks!.find((c) => c.gate === "accessibility")!.status).toBe("running");
  });
});

describe("the demo team with every checker", () => {
  it("uses every room: QA, security, accessibility, performance and review each do their part", async () => {
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await orchestrator.whenIdle();
    tools.answer(store.snapshot().actionItems.find((i) => i.answer === null)!.id, "Business days");
    await orchestrator.whenIdle();
    expect(store.tasks().every((t) => t.status === "review" && t.checks?.every((c) => c.status === "passed"))).toBe(true);
    const gates = new Set(store.tasks().flatMap((t) => (t.checks ?? []).map((c) => c.gate)));
    expect([...gates].sort()).toEqual(["accessibility", "performance", "qa", "review", "security"]);
    const said = (who: string) => store.snapshot().log.filter((l) => l.agentId === who && l.kind === "text").map((l) => l.text);
    expect(said("vint")).toContain('One thing has to change: The switch is an icon-only button with no name, so a screen reader just says "button" (WCAG 4.1.2 Name, Role, Value).');
    expect(said("radia")).toContain("The postcode is escaped before it's shown. No holes here. Approving.");
    expect(said("donald")).toContain("No new requests, no heavy re-renders. Approving.");
    const dark = store.tasks().find((t) => t.title === "Add a dark mode toggle")!;
    expect(dark.reviews?.accessibility).toMatchObject({ approved: true, changesAsked: 1 });
  });
});
