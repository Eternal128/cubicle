// The whole team, end to end, with the scripted runtime: from the human's
// first message to every task merged. Deterministic and instant.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { DEMO_TASKS } from "../../src/server/runtime/scripted.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
beforeEach(async () => {
  app = await demoApp();
});
afterEach(() => app.close());

describe("a demo team", () => {
  it("plans, builds, asks, and opens a PR per task", async () => {
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await orchestrator.whenIdle();

    // The lead planned every task and handed out one per worker.
    expect(store.tasks().map((t) => t.title)).toEqual(DEMO_TASKS.map((t) => t.title));
    expect(store.snapshot().messages.some((m) => m.from === "lead" && m.to === "human" && m.text.startsWith("Plan:"))).toBe(true);

    // Linus stopped to ask about shipping days.
    const question = store.snapshot().actionItems.find((i) => i.answer === null);
    expect(question).toMatchObject({ agentId: "linus" });
    expect(store.agent("linus")!.status).toBe("waiting");

    // Ada finished, so the lead gave her the third task, and she finished that too.
    expect(store.tasks().filter((t) => t.status === "review")).toHaveLength(2);

    tools.answer(question!.id, "Business days");
    await orchestrator.whenIdle();
    expect(store.tasks().every((t) => t.status === "review")).toBe(true);
    expect(store.tasks().every((t) => t.branch?.startsWith("feat/") && t.prUrl)).toBe(true);
    expect(store.snapshot().messages.at(-1)).toMatchObject({ from: "lead", to: "human" });
    expect(store.agents().every((a) => a.status === "idle")).toBe(true);
    expect(store.agents().every((a) => a.costUsd > 0)).toBe(true);

    // The human merges on GitHub; Cubicle notices and closes the loop.
    const ws = app.workspace as MemoryWorkspace;
    for (const url of ws.pullRequests.keys()) ws.merge(url);
    await tools.syncPullRequests();
    await orchestrator.whenIdle();
    expect(store.tasks().every((t) => t.status === "done")).toBe(true);
    expect(ws.desks.size).toBe(0);
  });

  it("stops every agent at once", async () => {
    const slow = app;
    slow.orchestrator.start();
    slow.tools.humanMessage("Go");
    slow.orchestrator.stop();
    expect(slow.store.running).toBe(false);
    expect(slow.store.agents().every((a) => a.status === "off")).toBe(true);
  });
});
