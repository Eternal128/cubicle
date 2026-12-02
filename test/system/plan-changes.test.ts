// The demo lead revising its plan when the human asks for a change, with the
// scripted team: a reply is a change to the plan on the table, not a new
// request, and "drop X" takes X out.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { PLAN_KEEP } from "../../src/server/core/tool-host.js";
import { DEMO_TASKS } from "../../src/server/runtime/scripted.js";
import { demoApp } from "../helpers.js";

let app: App;
beforeEach(async () => {
  app = await demoApp({ approvePlans: true });
});
afterEach(() => app.close());

const openPlan = () => app.store.snapshot().actionItems.find((i) => i.plan && i.answer === null);
const leadSaid = () => app.store.snapshot().messages.filter((m) => m.from === "lead").at(-1)?.text;

it("takes the reply after Keep planning as a change to the plan, not more work", async () => {
  const { store, tools, orchestrator } = app;
  orchestrator.start();
  tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
  await orchestrator.whenIdle();

  tools.answer(openPlan()!.id, PLAN_KEEP);
  await orchestrator.whenIdle();
  expect(leadSaid()).toBe("Tell me what to change, and I'll redraw the plan.");

  // The visitor answers in the chat. It's about the plan: still 3 tasks, and the card comes back.
  tools.humanMessage("Do the cart tests first");
  await orchestrator.whenIdle();
  expect(store.tasks().map((t) => t.title)).toEqual(DEMO_TASKS.map((t) => t.title));
  expect(leadSaid()).toBe('Noted: "Do the cart tests first". The plan is adjusted; have another look in Needs you.');
  expect(openPlan()?.plan?.taskIds).toHaveLength(3);

  // Dropping a task takes it out, and the card shows the smaller plan.
  tools.humanMessage("Drop the dark mode toggle");
  await orchestrator.whenIdle();
  expect(store.tasks().map((t) => t.title)).toEqual(DEMO_TASKS.slice(1).map((t) => t.title));
  expect(leadSaid()).toBe('Done: "Add a dark mode toggle" is out of the plan. Have another look in Needs you.');
  expect(openPlan()?.question).toBe("Here's my plan: 2 tasks, one pull request each. Start it?");

  // Typed on the card works the same way.
  tools.answer(openPlan()!.id, "skip the shipping estimate");
  await orchestrator.whenIdle();
  expect(store.tasks().map((t) => t.title)).toEqual(["Add tests for the cart total"]);
  expect(openPlan()?.plan?.taskIds).toHaveLength(1);
});
