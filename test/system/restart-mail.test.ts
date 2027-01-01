// Messages an agent hasn't read yet, when Cubicle closes: a paused agent's, a
// rate-limited one's, or anyone's while the team is stopped. They're saved,
// and read after the restart, once.
import { describe, expect, it } from "vitest";
import { Orchestrator } from "../../src/server/core/orchestrator.js";
import { type Persistence, Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { AgentRuntime, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { memoryPersistence } from "../helpers.js";

/** Cubicle started on what `persistence` holds. Turns end at once; `close` saves and stops, as the app does. */
function office(persistence: Persistence, workers = 2) {
  const store = Store.load(initialState("repo", workers, true), persistence);
  const requests: TurnRequest[] = [];
  const runtime: AgentRuntime = {
    name: "recorder",
    async *runTurn(request) {
      requests.push(request);
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  const workspace = new MemoryWorkspace();
  let tools: ToolHost;
  const orchestrator = new Orchestrator(store, runtime, workspace, { turnBudgetUsd: 1, agentBudgetUsd: 5, mcpUrl: () => "", mcpToken: () => "", resumePlan: () => tools.resumePlan() });
  tools = new ToolHost(store, workspace, (...args) => orchestrator.notify(...args));
  return {
    store,
    tools,
    orchestrator,
    promptsOf: (id: string) => requests.filter((r) => r.agent.id === id).map((r) => r.prompt),
    close: () => {
      orchestrator.stop();
      store.saveNow();
    },
  };
}

describe("unread mail when Cubicle restarts", () => {
  it("is read after the restart, in order and once", async () => {
    const persistence = memoryPersistence();
    const before = office(persistence);
    before.orchestrator.start();
    before.orchestrator.pause("ada");
    const sent = before.store.addMessage("human", "ada", "Use purple.");
    before.orchestrator.notify("ada", "human", sent.text, sent.id);
    before.orchestrator.notify("ada", "Cubicle", "And round corners.");
    before.close();

    const after = office(persistence);
    after.orchestrator.start();
    await after.orchestrator.whenIdle();
    expect(after.promptsOf("ada")).toEqual([]); // still paused
    expect(after.store.message(sent.id)!.delivery).toBe("waiting");
    after.orchestrator.resume("ada");
    await after.orchestrator.whenIdle();
    expect(after.promptsOf("ada")).toHaveLength(1);
    expect(after.promptsOf("ada")[0]).toMatch(/Use purple\..*And round corners\./s);
    expect(after.store.message(sent.id)!.delivery).toBe("seen");
    after.close();

    const again = office(persistence);
    again.orchestrator.start();
    await again.orchestrator.whenIdle();
    expect(again.promptsOf("ada")).toEqual([]);
  });

  it("keeps an answer you gave while the team was stopped, and that it was only a question", async () => {
    const persistence = memoryPersistence();
    const before = office(persistence);
    const ask = before.store.addActionItem("ada", "Blue or purple?");
    before.tools.answer(ask.id, "Purple");
    before.orchestrator.notify("lead", "human", "How is it going?", undefined, { mode: "ask" });
    before.close();

    const after = office(persistence);
    after.orchestrator.start();
    await after.orchestrator.whenIdle();
    expect(after.promptsOf("ada")[0]).toContain("Purple");
    expect(after.promptsOf("lead")).toEqual([expect.stringContaining("Ask mode: a question")]);
  });

  it("still tells a builder to carry on when all that waits is news", async () => {
    const persistence = memoryPersistence();
    const before = office(persistence);
    const task = before.store.addTask("Add dark mode", "Details.");
    before.store.updateTask(task.id, { status: "assigned", assigneeId: "ada", branch: "feat/dark" });
    before.store.updateAgent("ada", { taskId: task.id });
    before.orchestrator.notify("ada", "Cubicle", "Linus merged his part.", undefined, { wake: false });
    before.close();

    const after = office(persistence);
    after.orchestrator.start();
    await after.orchestrator.whenIdle();
    expect(after.promptsOf("ada")).toHaveLength(1);
    expect(after.promptsOf("ada")[0]).toMatch(/Linus merged his part\..*Cubicle was restarted/s);
  });

  it("drops the mail of someone who has left, and never shows mail to the UI", () => {
    const persistence = memoryPersistence();
    const before = office(persistence);
    before.orchestrator.notify("linus", "human", "Use purple.");
    expect(JSON.stringify(before.store.snapshot())).not.toContain("Use purple.");
    before.close();
    const without = office(persistence, 1);
    without.close();
    expect(office(persistence).store.mail("linus")).toEqual([]);
  });
});
