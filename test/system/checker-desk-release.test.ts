// A checker's desk goes only once their Claude Code turn is over: freeing them
// (taskId cleared) is immediate, removing the folder waits for afterTurn.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
let busy: Set<string>;
let calls: string[];

beforeEach(async () => {
  app = await demoApp({ checkers: ["qa"] });
  ws = app.workspace as MemoryWorkspace;
  busy = new Set();
  app.orchestrator.isBusy = (id: string) => busy.has(id);
  calls = [];
  const remove = ws.removeDesk.bind(ws);
  const create = ws.createDesk.bind(ws);
  ws.removeDesk = async (name) => {
    if (name === "Margaret") calls.push("removeDesk");
    return remove(name);
  };
  ws.createDesk = async (name, branch, from) => {
    if (name === "Margaret") calls.push("createDesk");
    return create(name, branch, from);
  };
});
afterEach(() => app.close());

const spec = { description: "Context.", goal: "Theme switch", acceptance: ["It switches", "It remembers"], risk: "low" as const };
const handoff = {
  title: "x",
  body: "Adds it.",
  tested: { commands: ["npm test"] },
  criteria: [
    { criterion: 1, met: true, evidence: "theme.test.ts" },
    { criterion: 2, met: true, evidence: "theme.test.ts: remembers after reload" },
  ],
};

async function builtBy(worker: "Ada" | "Linus", title: string) {
  await app.tools.createTask("lead", { ...spec, title });
  const task = app.store.tasks().find((t) => t.title === title)!;
  await app.tools.assignTask("lead", { taskId: task.id, workerName: worker });
  ws.commit(app.store.task(task.id)!.branch!, "Add it", ["src/a.ts"]);
  await app.tools.openPullRequest(worker.toLowerCase(), { ...handoff, title });
  return app.store.task(task.id)!;
}

describe("a checker freed mid-turn", () => {
  it("is freed at once by report_tests, but keeps their desk during the tool call", async () => {
    await builtBy("Ada", "First");
    calls.length = 0;
    busy.add("margaret");
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await app.tools.whenTestsDone();
    expect(app.store.agent("margaret")!).toMatchObject({ taskId: null, branch: null });
    expect(calls).not.toContain("removeDesk");
    expect(ws.desks.has("Margaret")).toBe(true);
  });

  it("loses the desk in afterTurn once the turn has ended", async () => {
    await builtBy("Ada", "First");
    busy.add("margaret");
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await app.tools.whenTestsDone();
    busy.delete("margaret");
    await app.tools.afterTurn("margaret");
    expect(ws.desks.has("Margaret")).toBe(false);
  });

  it("isn't given the next waiting check (no createDesk) until the turn ends", async () => {
    await builtBy("Ada", "First");
    const second = await builtBy("Linus", "Second");
    calls.length = 0;
    busy.add("margaret");
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await app.tools.whenTestsDone();
    expect(calls).toEqual([]);
    expect(app.store.agent("margaret")!.taskId).toBeNull();
    expect(app.store.task(second.id)!.note).toBe("Waiting for Margaret (QA)");

    busy.delete("margaret");
    await app.tools.afterTurn("margaret");
    expect(calls[0]).toBe("removeDesk");
    expect(calls.filter((c) => c === "createDesk")).toHaveLength(1);
    expect(calls.lastIndexOf("createDesk")).toBeGreaterThan(calls.indexOf("removeDesk"));
    expect(app.store.agent("margaret")!.taskId).toBe(second.id);
    expect(ws.desks.get("Margaret")?.branch).toBe(second.branch);
  });

  it("with two checks waiting, hands out one at a time", async () => {
    await builtBy("Ada", "First");
    const second = await builtBy("Linus", "Second");
    await app.tools.createTask("lead", { ...spec, title: "Third" });
    const third = app.store.tasks().find((t) => t.title === "Third")!;
    await app.tools.assignTask("lead", { taskId: third.id, workerName: "Ada" });
    ws.commit(app.store.task(third.id)!.branch!, "Add it", ["src/c.ts"]);
    await app.tools.openPullRequest("ada", { ...handoff, title: "Third" });

    busy.add("margaret");
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await app.tools.whenTestsDone();
    busy.delete("margaret");
    await app.tools.afterTurn("margaret");
    expect(app.store.agent("margaret")!.taskId).toBe(second.id);
    expect(app.store.task(third.id)!.note).toBe("Waiting for Margaret (QA)");
  });

  it("tells the human when removal after the turn fails", async () => {
    await builtBy("Ada", "First");
    busy.add("margaret");
    await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
    await app.tools.whenTestsDone();
    ws.removeDesk = async () => {
      throw new Error("git worktree remove failed.");
    };
    busy.delete("margaret");
    await app.tools.afterTurn("margaret");
    const told = app.store.snapshot().messages.filter((m) => m.to === "human").map((m) => m.text);
    expect(told).toContain("Couldn't clear Margaret's desk: git worktree remove failed. It's in .cubicle/desks/margaret.");
  });
});

describe("a check abandoned mid-turn", () => {
  it("keeps the desk until the turn ends when the PR is merged", async () => {
    const task = await builtBy("Ada", "First");
    calls.length = 0;
    busy.add("margaret");
    ws.merge(task.prUrl!);
    await app.tools.syncPullRequests();
    expect(app.store.task(task.id)!.status).toBe("done");
    expect(app.store.agent("margaret")!.taskId).toBeNull();
    expect(calls).not.toContain("removeDesk");
    expect(ws.desks.has("Margaret")).toBe(true);

    busy.delete("margaret");
    await app.tools.afterTurn("margaret");
    expect(ws.desks.has("Margaret")).toBe(false);
  });
});

describe("a checker freed between turns", () => {
  it("loses the desk at once", async () => {
    const task = await builtBy("Ada", "First");
    ws.merge(task.prUrl!);
    await app.tools.syncPullRequests();
    expect(app.store.agent("margaret")!.taskId).toBeNull();
    expect(ws.desks.has("Margaret")).toBe(false);
  });

  it("clears a leftover desk before reusing it for the next check", async () => {
    ws.desks.set("Margaret", { branch: "stale", path: "x" } as never);
    await builtBy("Ada", "First");
    expect(calls.indexOf("removeDesk")).toBeLessThan(calls.indexOf("createDesk"));
  });
});
