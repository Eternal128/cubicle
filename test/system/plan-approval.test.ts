// Plan approval, like accepting a plan in Claude Code: the lead plans, you see
// the plan, and nobody starts until you click Start. Scripted team, instant.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { DEMO_TASKS } from "../../src/server/runtime/scripted.js";
import { demoApp } from "../helpers.js";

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
