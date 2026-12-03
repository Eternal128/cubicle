// The security, accessibility and performance auditors, through the real
// tool host with the in-memory repo: each task reaches the auditors it needs,
// in order, and each verdict is checked like the reviewer's.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { applySettings, currentSettings } from "../../src/server/core/settings.js";
import { configSchema } from "../../src/shared/schemas.js";
import { CHECKERS } from "../../src/shared/checkers.js";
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
  await app.tools.whenTestsDone();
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
    await app.tools.whenTestsDone();
    expect(await app.tools.getMyTask("vint")).toMatch(/You asked for these changes last time[\s\S]*The switch has no name/);
    await submit("vint", approve);
    expect(app.store.task(task.id)!.reviews?.accessibility).toMatchObject({ approved: true, changesAsked: 1 });
  });

  it("hand changes to a busy builder as soon as their turn ends, not at the next sync", async () => {
    const first = await built("Add a dark mode toggle", "Ada");
    // Ada starts another task before Vint's verdict comes in.
    await app.tools.createTask("lead", { title: "Write the changelog", description: "Context.", goal: "Notes", acceptance: ["It's written"], risk: "low" });
    const second = app.store.tasks().find((t) => t.title === "Write the changelog")!;
    await app.tools.assignTask("lead", { taskId: second.id, workerName: "Ada" });
    await submit("vint", { ...approve, verdict: "request_changes", findings: [{ severity: "critical", axis: "accessibility", file: "src/app.ts", issue: "Keyboard trap.", fix: "Let Escape close it." }] });
    expect(app.store.task(first.id)!.note).toBe("Accessibility changes waiting for Ada");

    ws.commit(app.store.task(second.id)!.branch!, "Write it", ["CHANGELOG.md"]);
    await app.tools.openPullRequest("ada", handoff("Write the changelog"));
    // Not inside her open_pull_request call: her process still has its worktree, which the hand-back would swap.
    expect(app.store.task(first.id)!.note).toBe("Accessibility changes waiting for Ada");
    await app.tools.afterTurn("ada"); // her turn ends
    expect(app.store.task(first.id)).toMatchObject({ status: "in_progress", note: "Fixing what Vint asked for" });
    expect(app.store.agent("ada")!.taskId).toBe(first.id);
  });

  it("never gives one auditor two tasks, even when two hand-offs race, and nothing is left running with nobody on it", async () => {
    // Setting up a desk takes real time with git: make every desk slow, so the hand-offs overlap.
    const createDesk = ws.createDesk.bind(ws);
    ws.createDesk = async (name, branch) => {
      await new Promise((r) => setTimeout(r, 20));
      return createDesk(name, branch);
    };
    app.store.updateAgent("vint", { paused: true });
    const t1 = await built("Add a dark mode toggle", "Ada");
    const t2 = await built("Restyle the cart button", "Linus");
    app.store.updateAgent("vint", { paused: false });
    // Both are waiting for Vint; two dispatches run at once.
    await Promise.all([app.tools.reconcileChecks(), app.tools.reconcileChecks()]);
    const held = [t1, t2].filter((t) => app.store.task(t.id)!.checks!.find((c) => c.gate === "accessibility")!.status === "running");
    expect(held).toHaveLength(1);
    expect(app.store.agent("vint")!.taskId).toBe(held[0]!.id);

    // A check left running by a lost race, with nobody on it, goes back in the queue.
    const other = held[0]!.id === t1.id ? t2 : t1;
    app.store.updateTask(other.id, { checks: app.store.task(other.id)!.checks!.map((c) => (c.gate === "accessibility" ? { ...c, status: "running" as const } : c)) });
    await app.tools.reconcileChecks();
    expect(app.store.task(other.id)!.checks!.find((c) => c.gate === "accessibility")).toMatchObject({ status: "pending", note: "Picked up again" });
    await submit("vint", approve);
    expect(app.store.agent("vint")!.taskId).toBe(other.id);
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

describe("hiring, pausing and letting go of auditors", () => {
  const deps = () => ({ store: app.store, orchestrator: app.orchestrator, runtime: { configure: () => undefined } as never, tools: app.tools });
  const config = () => configSchema.parse({ workers: 2, ...Object.fromEntries(CHECKERS.map((c) => [c.role, { enabled: true }])) });

  it("waits for a paused auditor, and starts as soon as they're back", async () => {
    app.store.updateAgent("vint", { paused: true });
    const task = await built("Add a dark mode toggle");
    expect(app.store.task(task.id)!.note).toBe("Waiting for Vint (Accessibility)");
    app.store.updateAgent("vint", { paused: false });
    await app.tools.reconcileChecks();
    expect(app.store.agent("vint")!.taskId).toBe(task.id);
  });

  it("won't let an auditor go mid-audit, and skips their waiting checks once they're gone", async () => {
    const busy = await built("Add a dark mode toggle", "Ada");
    const settings = currentSettings(app.store.agents(), config());
    expect(() => applySettings(deps(), { ...settings, accessibility: { ...settings.accessibility, enabled: false } }, config())).toThrow(
      'Vint is auditing "Add a dark mode toggle". Let them finish before changing the accessibility auditor.',
    );
    await submit("vint", approve); // done with it; it moves on to the reviewer
    app.store.updateAgent("vint", { paused: true });
    const waiting = await built("Restyle the cart button", "Linus");
    expect(app.store.task(waiting.id)!.note).toBe("Waiting for Vint (Accessibility)");
    applySettings(deps(), { ...currentSettings(app.store.agents(), config()), accessibility: { enabled: false, name: "Vint" } }, config());
    await app.tools.reconcileChecks();
    expect(app.store.task(waiting.id)!.checks!.find((c) => c.gate === "accessibility")).toEqual({
      gate: "accessibility",
      status: "skipped",
      note: "Nobody is hired for Accessibility any more",
    });
    expect(app.store.task(busy.id)!.reviews?.accessibility?.approved).toBe(true);
  });

  it("renames an auditor who's free: the new one starts fresh, in the same room", async () => {
    const settings = currentSettings(app.store.agents(), config());
    applySettings(deps(), { ...settings, security: { enabled: true, name: "Whitfield" } }, config());
    expect(app.store.checker("security")).toMatchObject({ id: "whitfield", name: "Whitfield", role: "security" });
    expect(app.store.agent("radia")).toBeUndefined();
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
    expect(said("radia")).toContain("Followed every input to where it's used: checked and escaped. No holes here. Approving.");
    expect(said("donald")).toContain("No new requests, no heavy re-renders. Approving.");
    const dark = store.tasks().find((t) => t.title === "Add a dark mode toggle")!;
    expect(dark.reviews?.accessibility).toMatchObject({ approved: true, changesAsked: 1 });
  });
});
