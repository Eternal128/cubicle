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

  it("plans whatever the human asks for, and follow-up requests too", async () => {
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    tools.humanMessage("i want to make a website to have ecommerce");
    await orchestrator.whenIdle();
    expect(store.tasks().map((t) => t.title)).toEqual([
      "Build the product listing page",
      "Add a shopping cart",
      "Add checkout with an order summary",
    ]);
    expect(store.snapshot().messages.find((m) => m.from === "lead" && m.to === "human")?.text).toMatch(/^Plan: 3 tasks, one PR each, for an online store\./);
    // The lead briefs each worker it hands a task to.
    expect(store.snapshot().messages.filter((m) => m.from === "lead" && m.to !== "human").map((m) => m.to).sort()).toEqual(["ada", "ada", "linus"]);

    // Linus asked about the cart; he doesn't carry on until he's answered.
    const question = store.snapshot().actionItems.find((i) => i.answer === null)!;
    expect(question).toMatchObject({ agentId: "linus" });
    expect(store.task(store.agent("linus")!.taskId!)!.status).toBe("in_progress");

    tools.humanMessage("Also start a blog");
    await orchestrator.whenIdle();
    expect(store.tasks().map((t) => t.title)).toContain("Add the blog post list");
    expect(store.task(store.agent("linus")!.taskId!)!.status).toBe("in_progress"); // still waiting

    tools.humanMessage("Also start a blog");
    await orchestrator.whenIdle();
    expect(store.snapshot().messages.at(-1)?.text).toMatch(/already on a blog/);

    tools.answer(question.id, "Save it in their browser");
    await orchestrator.whenIdle();
    // The blog plan has its own question; answer whatever comes up until the team is done.
    for (let open = store.snapshot().actionItems.find((i) => i.answer === null); open; open = store.snapshot().actionItems.find((i) => i.answer === null)) {
      tools.answer(open.id, "Yes, that's fine");
      await orchestrator.whenIdle();
    }
    expect(store.tasks()).toHaveLength(6);
    expect(store.tasks().filter((t) => t.status === "backlog")).toHaveLength(0);
    expect(store.tasks().every((t) => t.status === "review")).toBe(true);
  });

  it("picks unfinished work back up after a stop", async () => {
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    tools.humanMessage("Polish the store");
    await orchestrator.whenIdle(); // Linus is waiting on a question; Ada's work is done
    const question = store.snapshot().actionItems.find((i) => i.answer === null)!;
    orchestrator.stop();

    // While stopped, the answer arrives; on start, Linus resumes and finishes.
    tools.answer(question.id, "Business days");
    orchestrator.start();
    await orchestrator.whenIdle();
    expect(store.tasks().every((t) => t.status === "review")).toBe(true);
  });

  it("reminds a worker with an unfinished task when the team restarts", async () => {
    const { store, tools, orchestrator } = app;
    const task = store.addTask("Add a dark mode toggle", "Header switch.");
    await tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    orchestrator.stop(); // assignment mail can't run while stopped
    const before = store.snapshot().log.length;
    orchestrator.start();
    await orchestrator.whenIdle();
    expect(store.task(task.id)!.status).toBe("review");
    expect(store.snapshot().log.slice(before).some((l) => l.agentId === "ada" && l.kind === "system")).toBe(true);
  });

  it("nudges an agent on request", async () => {
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    tools.nudge("linus");
    await orchestrator.whenIdle();
    expect(store.snapshot().messages.at(-1)).toMatchObject({ from: "human", to: "linus" });
    expect(store.agent("linus")!.turns).toBe(1);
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
