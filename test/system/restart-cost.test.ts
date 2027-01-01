// What an agent has spent, across a restart of Cubicle. Claude Code reports a
// resumed session's running total, so the last total seen has to survive too.
import { expect, it } from "vitest";
import { turnCost } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { memoryPersistence } from "../helpers.js";

it("counts only what a resumed session adds after a restart", () => {
  const persistence = memoryPersistence();
  const start = () => Store.load(initialState("repo", 1, true), persistence);
  let store = start();
  store.updateAgent("ada", { sessionId: "s1" });
  for (const total of [1.6, 1.65, 1.7]) {
    store.updateAgent("ada", turnCost(store.agent("ada")!, { costUsd: total, sessionTotal: true }));
    store.saveNow();
    store = start(); // Cubicle restarts after every turn
  }
  expect(store.agent("ada")!.costUsd).toBe(1.7);
});
