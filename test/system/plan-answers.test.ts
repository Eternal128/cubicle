// The plan card answered in the human's own words, with the scripted team.
import { afterEach, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { demoApp } from "../helpers.js";

let app: App;
afterEach(() => app.close());

it("starts the plan on a yes in the human's own words", async () => {
  app = await demoApp({ approvePlans: true });
  const { store, tools, orchestrator } = app;
  orchestrator.start();
  tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
  await orchestrator.whenIdle();
  const plan = store.snapshot().actionItems.find((i) => i.plan && i.answer === null)!;

  tools.answer(plan.id, "Yes, start it");
  await orchestrator.whenIdle();
  expect(store.tasks().some((t) => t.awaitingApproval)).toBe(false);
  expect(store.snapshot().messages.some((m) => m.from === "lead" && m.text.startsWith("Off we go."))).toBe(true);
  expect(store.snapshot().actionItems.filter((i) => i.plan && i.answer === null)).toHaveLength(0); // no second card asking again
});
