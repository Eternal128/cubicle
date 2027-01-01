// Tasks marked as being built with nobody on them: you closed the pull
// request, or the builder left the team. Each can always be given to someone
// else, dropped, or finished by you.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { applySettings, currentSettings } from "../../src/server/core/settings.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { configSchema } from "../../src/shared/schemas.js";
import { demoApp, memoryPersistence } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
beforeEach(async () => {
  app = await demoApp({ checkers: ["reviewer"], workers: 3 });
  ws = app.workspace as MemoryWorkspace;
});
afterEach(() => app.close());

const handoff = { title: "Add dark mode", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "a.test.ts" }] };

async function assigned() {
  await app.tools.createTask("lead", { title: "Add dark mode", description: "Context.", goal: "It works", acceptance: ["It works"], risk: "low" });
  const { id } = app.store.tasks()[0]!;
  await app.tools.assignTask("lead", { taskId: id, workerName: "Ada" });
  return app.store.task(id)!;
}

/** Ada's pull request is open and the reviewer has it. */
async function handedIn() {
  const task = await assigned();
  ws.commit(task.branch!, "Add dark mode", ["src/theme.ts"]);
  await app.tools.openPullRequest("ada", handoff);
  return task;
}

async function approved() {
  const task = await handedIn();
  await app.tools.submitReview("edsger", { taskId: task.id, verdict: "approve", summary: "Fine.", findings: [], doneWell: [] });
  expect(task.status).toBe("review");
  return task;
}

/** You close Ada's pull request: her task goes back to assigned, with nobody on it. */
async function closed() {
  const task = await approved();
  ws.pullRequests.get(task.prUrl!)!.state = "closed";
  await app.tools.syncPullRequests();
  expect(task).toMatchObject({ status: "assigned", assigneeId: "ada" });
  return task;
}

/** Settings without Ada. */
function adaLeaves() {
  const config = configSchema.parse({ workers: 3, approvePlans: false });
  const form = currentSettings(app.store.agents(), config);
  applySettings({ store: app.store, orchestrator: app.orchestrator, runtime: { name: "none", async *runTurn() {} }, tools: app.tools }, { ...form, team: form.team.filter((m) => m.name !== "Ada") }, config);
}

describe("a task whose pull request you closed", () => {
  it("can go to another builder, even while the last one's desk still has the branch", async () => {
    const task = await closed();
    await ws.createDesk("Ada", task.branch!);
    app.store.updateAgent("ada", { branch: task.branch });
    ws.dirty.set("Ada", ["notes.txt"]);
    await app.tools.assignTask("lead", { taskId: task.id, workerName: "Linus" });
    expect(task).toMatchObject({ status: "assigned", assigneeId: "linus" });
    expect(ws.desks.get("Linus")?.branch).toBe(task.branch);
    expect(app.store.agent("ada")!.branch).toBeNull();
    expect(app.store.snapshot().messages.some((m) => /Ada left 1 uncommitted files/.test(m.text))).toBe(true);
  });

  it("can be dropped by the lead, who is told nobody is on it", async () => {
    const task = await closed();
    expect(app.tools.listTasks()).toContain("nobody is on it");
    expect(app.tools.dropTask("lead", { taskId: task.id })).toContain(`Its branch ${task.branch} is kept in git.`);
    expect(app.store.task(task.id)).toBeUndefined();
  });

  it("can be marked done by you", async () => {
    const task = await closed();
    await app.tools.markDone(task.id);
    expect(task.status).toBe("done");
  });
});

describe("a task somebody is building", () => {
  it("can't be dropped, marked done or given away", async () => {
    const task = await assigned();
    expect(() => app.tools.dropTask("lead", { taskId: task.id })).toThrow(/only tasks nobody is on can be dropped/);
    await expect(app.tools.markDone(task.id)).rejects.toThrow('Someone is still building "Add dark mode"');
    await expect(app.tools.assignTask("lead", { taskId: task.id, workerName: "Linus" })).rejects.toThrow("is assigned to Ada");
    expect(task).toMatchObject({ status: "assigned", assigneeId: "ada" });
  });
});

describe("a task whose builder left the team", () => {
  it("goes to the lead when a check wants changes, and another builder can take it", async () => {
    const task = await handedIn();
    adaLeaves();
    await app.tools.submitReview("edsger", {
      taskId: task.id,
      verdict: "request_changes",
      summary: "One thing.",
      findings: [{ severity: "required", axis: "correctness", file: "src/theme.ts", issue: "The choice isn't saved.", fix: "Save it." }],
      doneWell: [],
    });
    expect(task).toMatchObject({ status: "assigned", assigneeId: null, note: "Review changes: its builder left the team" });
    await app.tools.assignTask("lead", { taskId: task.id, workerName: "Linus" });
    expect(task).toMatchObject({ assigneeId: "linus" });
  });

  it("goes to the lead when its pull request's CI fails", async () => {
    const task = await approved();
    adaLeaves();
    ws.setHealth(task.prUrl!, { checks: "failing", failing: ["build"] });
    await app.tools.syncPullRequests();
    expect(task).toMatchObject({ status: "assigned", assigneeId: null });
  });

  it("can be given away when they left while Cubicle was closed", async () => {
    const task = await assigned();
    const persistence = memoryPersistence();
    persistence.save(app.store.snapshot());
    const store = Store.load(initialState("repo", 2, true, [{ name: "Linus", skill: "backend" }, { name: "Grace", skill: "docs" }]), persistence);
    const tools = new ToolHost(store, ws, () => undefined);
    await tools.assignTask("lead", { taskId: task.id, workerName: "Linus" }); // Ada's old desk still has the branch
    expect(store.task(task.id)).toMatchObject({ status: "assigned", assigneeId: "linus" });
    expect(ws.desks.get("Linus")?.branch).toBe(task.branch);
  });
});

describe("a part of a ticket", () => {
  it("isn't marked done by hand: its work isn't in the ticket's branch", async () => {
    await app.tools.startTicket("PROJ-12: Dark mode", "feature/PROJ-12-dark");
    await app.tools.createTask("lead", { title: "Add dark mode", description: "Context.", goal: "It works", acceptance: ["It works"], risk: "low" });
    const part = app.store.tasks().find((t) => t.partOf)!;
    await app.tools.assignTask("lead", { taskId: part.id, workerName: "Ada" });
    app.store.updateAgent("ada", { taskId: null });
    await expect(app.tools.markDone(part.id)).rejects.toThrow(/is part of a ticket/);
    expect(app.tools.dropTask("lead", { taskId: part.id })).toMatch(/^Dropped/);
  });
});
