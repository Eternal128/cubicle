// Plan approval, like accepting a plan in Claude Code: the lead plans, you see
// the plan, and nobody starts until you click Start. Scripted team, instant.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { App } from "../../src/server/app.js";
import { DEMO_TASKS } from "../../src/server/runtime/scripted.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp, memoryPersistence } from "../helpers.js";

let app: App;
beforeEach(async () => {
  app = await demoApp({ approvePlans: true });
});
afterEach(() => app.close());

const openItems = () => app.store.snapshot().actionItems.filter((i) => i.answer === null);

it("holds the plan until you start it, takes changes, then hands the tasks out", async () => {
  const { store, tools, orchestrator } = app;
  orchestrator.start();
  tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
  await orchestrator.whenIdle();

  // The lead planned, and stopped there: one card with the whole plan, nobody working.
  expect(store.tasks().map((t) => t.title)).toEqual(DEMO_TASKS.map((t) => t.title));
  expect(store.tasks().every((t) => t.awaitingApproval && t.assigneeId === null)).toBe(true);
  const [plan] = openItems();
  expect(openItems()).toHaveLength(1);
  expect(plan).toMatchObject({ agentId: "lead", question: "Here's my plan: 3 tasks, one pull request each. Start it?" });
  expect(plan!.plan!.taskIds).toEqual(store.tasks().map((t) => t.id));
  expect(plan!.options!.map((o) => [o.label, o.recommended ?? false])).toEqual([
    ["Start", true],
    ["Keep planning", false],
  ]);
  expect(store.lead().status).toBe("waiting");
  expect(store.snapshot().messages.at(-1)?.text).toMatch(/^Plan: 3 tasks.*click Start/);

  // The lead can't jump the gun, and the card can't be waved away.
  await expect(tools.assignTask("lead", { taskId: store.tasks()[0]!.id, workerName: "Ada" })).rejects.toThrow(/in a plan the human hasn't started yet/);
  expect(() => tools.dismiss(plan!.id)).toThrow(/A plan can't be dismissed/);

  // A change: the lead hears it, and the plan comes back for another look.
  tools.answer(plan!.id, "Do the cart tests first");
  await orchestrator.whenIdle();
  expect(store.snapshot().messages.some((m) => m.from === "lead" && m.text.includes('Noted: "Do the cart tests first"'))).toBe(true);
  expect(store.tasks().every((t) => t.awaitingApproval && t.assigneeId === null)).toBe(true);
  const [again] = openItems();
  expect(again?.id).not.toBe(plan!.id);
  expect(again?.plan?.taskIds).toHaveLength(3);

  // Start: the tasks go out to the workers.
  tools.answer(again!.id, "Start");
  await orchestrator.whenIdle();
  expect(store.tasks().some((t) => t.awaitingApproval)).toBe(false);
  expect(store.tasks().filter((t) => t.assigneeId).map((t) => t.assigneeId)).toEqual(expect.arrayContaining(["ada", "linus"]));
  expect(store.snapshot().messages.some((m) => m.from === "lead" && m.text.startsWith("Off we go."))).toBe(true);
});

it("turned off, the team goes straight to work", async () => {
  const off = await demoApp({ approvePlans: false });
  try {
    off.orchestrator.start();
    off.tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await off.orchestrator.whenIdle();
    expect(off.store.snapshot().actionItems.some((i) => i.plan)).toBe(false);
    expect(off.store.tasks().some((t) => t.assigneeId === "ada")).toBe(true);
  } finally {
    await off.close();
  }
});

/** Saves Settings the way the window does: what's there now, with plan approval switched. */
async function setApprovePlans(on: boolean): Promise<void> {
  const current = (await (await fetch(`${app.url}/api/settings`)).json()) as Record<string, unknown>;
  const res = await fetch(`${app.url}/api/settings`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...current, approvePlans: on }),
  });
  expect(res.status).toBe(200);
}

const REQUEST = "Polish the store before launch: dark mode, a shipping estimate, and cart tests.";

it("turning approval off while the plan card is open starts the plan", async () => {
  const { store, tools, orchestrator } = app;
  orchestrator.start();
  tools.humanMessage(REQUEST);
  await orchestrator.whenIdle();
  expect(openItems().filter((i) => i.plan)).toHaveLength(1);

  await setApprovePlans(false);
  await orchestrator.whenIdle();
  expect(openItems().filter((i) => i.plan)).toHaveLength(0); // the card closed: nothing left to answer
  expect(store.tasks().some((t) => t.awaitingApproval)).toBe(false);
  expect(store.tasks().filter((t) => t.assigneeId).map((t) => t.assigneeId)).toEqual(expect.arrayContaining(["ada", "linus"]));
});

it("turning approval off after Keep planning doesn't strand the plan", async () => {
  const { store, tools, orchestrator } = app;
  orchestrator.start();
  tools.humanMessage(REQUEST);
  await orchestrator.whenIdle();
  const [plan] = openItems();

  // Keep planning, then untick the setting before the lead's next turn.
  orchestrator.stop();
  tools.answer(plan!.id, "Keep planning");
  await setApprovePlans(false);
  orchestrator.start();
  await orchestrator.whenIdle();

  expect(store.tasks().some((t) => t.awaitingApproval)).toBe(false);
  expect(store.tasks().filter((t) => t.assigneeId).map((t) => t.assigneeId)).toEqual(expect.arrayContaining(["ada", "linus"]));
  expect(store.snapshot().messages.some((m) => m.from === "lead" && m.text.startsWith("Off we go."))).toBe(true);
});

it("keeps a change you asked for while the team was stopped, across a restart", async () => {
  await app.close();
  const saved = memoryPersistence();
  app = await demoApp({ approvePlans: true, persistence: saved });
  app.orchestrator.start();
  app.tools.humanMessage(REQUEST);
  await app.orchestrator.whenIdle();
  const [plan] = openItems();

  // Stop the team, answer the card with a change, and close Cubicle before the lead hears it.
  app.orchestrator.stop();
  app.tools.answer(plan!.id, "Do the cart tests first");
  await app.close();

  app = await demoApp({ approvePlans: true, persistence: saved });
  const { store, tools, orchestrator } = app;
  expect(store.tasks().every((t) => t.awaitingApproval)).toBe(true);
  orchestrator.start();
  await orchestrator.whenIdle();

  // The lead got the change again, and the plan is back in Needs you.
  expect(store.snapshot().messages.some((m) => m.from === "lead" && m.text.includes('Noted: "Do the cart tests first"'))).toBe(true);
  const [again] = openItems();
  expect(again?.plan?.taskIds).toEqual(store.tasks().map((t) => t.id));
  expect(store.lead().status).toBe("waiting");

  tools.answer(again!.id, "Start");
  await orchestrator.whenIdle();
  expect(store.tasks().filter((t) => t.assigneeId).map((t) => t.assigneeId)).toEqual(expect.arrayContaining(["ada", "linus"]));
});

it("shows the plan card again after a restart when it was never answered", async () => {
  await app.close();
  const saved = memoryPersistence();
  app = await demoApp({ approvePlans: true, persistence: saved });
  app.orchestrator.start();
  app.tools.humanMessage(REQUEST);
  await app.orchestrator.whenIdle();
  const [plan] = openItems();
  // The card is closed out from under the plan (as an older Cubicle could leave it), then Cubicle restarts.
  app.store.dismissActionItem(plan!.id);
  await app.close();

  app = await demoApp({ approvePlans: true, persistence: saved });
  const turns = app.store.lead().turns;
  app.orchestrator.start();
  await app.orchestrator.whenIdle();
  const [again] = openItems();
  expect(again?.plan?.taskIds).toEqual(app.store.tasks().map((t) => t.id));
  expect(app.store.lead().turns).toBe(turns); // shown straight from the saved plan: no paid turn for the lead
});

it("starts a saved plan when Cubicle restarts with approval off", async () => {
  await app.close();
  const saved = memoryPersistence();
  app = await demoApp({ approvePlans: true, persistence: saved });
  app.orchestrator.start();
  app.tools.humanMessage(REQUEST);
  await app.orchestrator.whenIdle();
  await app.close();

  app = await demoApp({ approvePlans: false, persistence: saved });
  const { store, orchestrator } = app;
  orchestrator.start();
  await orchestrator.whenIdle();
  expect(openItems().filter((i) => i.plan)).toHaveLength(0);
  expect(store.tasks().some((t) => t.awaitingApproval)).toBe(false);
  expect(store.tasks().filter((t) => t.assigneeId).map((t) => t.assigneeId)).toEqual(expect.arrayContaining(["ada", "linus"]));
});

it("doesn't tell the lead to assign an unblocked task whose plan hasn't started", async () => {
  const { store, tools, orchestrator } = app;
  const ws = app.workspace as MemoryWorkspace;
  const spec = { goal: "Search", acceptance: ["Search works"], risk: "low" as const };
  await tools.createTask("lead", { title: "Add a search box", description: "UI.", ...spec });
  const box = store.tasks()[0]!;
  await tools.createTask("lead", { title: "Add search filters", description: "More UI.", ...spec, dependsOn: [box.id] });
  const filters = store.tasks()[1]!;
  await tools.afterTurn("lead"); // the plan card for both
  tools.answer(openItems()[0]!.id, "Start");
  // A later plan, not started yet, also waits for the search box.
  await tools.createTask("lead", { title: "Add search history", description: "Even more UI.", ...spec, dependsOn: [box.id] });
  const history = store.tasks()[2]!;
  expect(store.task(history.id)!.awaitingApproval).toBe(true);

  await tools.assignTask("lead", { taskId: box.id, workerName: "Ada" });
  orchestrator.start();
  await orchestrator.whenIdle();
  expect(store.task(box.id)!.status).toBe("review");

  const notify = vi.spyOn(orchestrator, "notify");
  ws.merge(store.task(box.id)!.prUrl!);
  await tools.syncPullRequests();
  const merged = notify.mock.calls.find(([to, , text]) => to === "lead" && text.includes("was merged"));
  expect(merged?.[2]).toContain(`That unblocks ${filters.id} "Add search filters"`);
  expect(merged?.[2]).not.toContain(history.id);
  expect(store.task(history.id)).toMatchObject({ status: "spec_ready", awaitingApproval: true });
  await orchestrator.whenIdle();
});
