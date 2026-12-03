// The scripted team and Ask mode: a question is answered and never planned.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { demoApp } from "../helpers.js";

let app: App;
beforeEach(async () => {
  app = await demoApp();
});
afterEach(() => app.close());

const leadSaid = () => app.store.snapshot().messages.filter((m) => m.from === "lead" && m.to === "human").map((m) => m.text);
const REQUEST = "Polish the store before launch: dark mode, a shipping estimate, and cart tests.";

it("answers an Ask message and adds no task, then plans the next Build message", async () => {
  const { store, tools, orchestrator } = app;
  // Sent while Cubicle is stopped, as the REST handler does it: start, then the message.
  orchestrator.start();
  tools.humanMessage(REQUEST, undefined, "ask");
  await orchestrator.whenIdle();

  expect(store.tasks()).toEqual([]);
  expect(leadSaid()).toEqual(["Just answering, nothing planned: the board is empty. Send it in Build mode if you want it built."]);
  expect(store.snapshot().log.filter((e) => e.kind === "error")).toEqual([]);

  tools.humanMessage(REQUEST);
  await orchestrator.whenIdle();
  expect(store.tasks()).toHaveLength(3);
});

it("answers the Ask and plans the Build when both wait for the same turn", async () => {
  const { store, tools, orchestrator } = app;
  tools.humanMessage("How big is this?", undefined, "ask");
  tools.humanMessage(REQUEST, undefined, "build");
  orchestrator.start();
  await orchestrator.whenIdle();

  expect(store.tasks()).toHaveLength(3);
  expect(leadSaid()[0]).toMatch(/^Just answering/);
});
