// Ways a task could get stuck for good: a restart with a ticket open, a task
// the human marks done by hand, and the lead editing a ticket. Through the
// real tool host and store, with the in-memory repo and the scripted team.
import { afterEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { demoApp, memoryPersistence } from "../helpers.js";

const BRANCH = "feature/PROJ-12-polish-the-store";
const spec = { goal: "Do the thing", acceptance: ["It works"], risk: "low" as const };

let apps: App[] = [];
afterEach(async () => {
  await Promise.all(apps.map((a) => a.close()));
  apps = [];
});
const open = async (...args: Parameters<typeof demoApp>) => {
  const app = await demoApp(...args);
  apps.push(app);
  return app;
};

describe("a restart with a ticket open", () => {
  it("keeps the ticket in backlog, so it can still take parts", async () => {
    const persistence = memoryPersistence();
    const before = await open({ persistence });
    const ticket = await before.tools.startTicket("PROJ-12: Polish the store.", BRANCH);
    await before.close({ keepAgents: false });

    const after = await open({ persistence });
    expect(after.store.task(ticket.id)!.status).toBe("backlog");
    await expect(after.tools.createTask("lead", { title: "Dark mode", description: "A part.", ...spec })).resolves.toMatch(/task_/);
  });

  it("still makes an unblocked task from an older save ready to assign", async () => {
    const persistence = memoryPersistence();
    const before = await open({ persistence });
    const task = before.store.addTask("Old task", "Saved before specs.", [], undefined, true);
    expect(task.status).toBe("backlog");
    await before.close({ keepAgents: false });

    const after = await open({ persistence });
    expect(after.store.task(task.id)!.status).toBe("spec_ready");
  });

  it("frees a task an older version left in backlog after its blocker was marked done", async () => {
    const persistence = memoryPersistence();
    const before = await open({ persistence });
    const blocker = before.store.addTask("Add a search box", "UI.", [], undefined, true);
    const waiting = before.store.addTask("Show search results", "Needs the box.", [blocker.id], undefined, true);
    const elsewhere = before.store.addTask("Still blocked", "Needs the results.", [waiting.id], undefined, true);
    await before.close({ keepAgents: false });
    // The old bug: the blocker reached done and its dependent stayed in backlog.
    const saved = persistence.load()!;
    persistence.save({ ...saved, tasks: saved.tasks.map((t) => (t.id === blocker.id ? { ...t, status: "done" as const } : t)) });

    const after = await open({ persistence });
    expect(after.store.task(waiting.id)!.status).toBe("spec_ready");
    expect(after.store.task(elsewhere.id)!.status).toBe("backlog"); // its blocker isn't done
  });
});

/** Has Ada build `taskId` with the scripted team, so it waits in review for the human. */
async function buildToReview(app: App, taskId: string) {
  await app.tools.assignTask("lead", { taskId, workerName: "Ada" });
  app.orchestrator.start();
  await app.orchestrator.whenIdle();
  app.orchestrator.stop();
  expect(app.store.task(taskId)!.status).toBe("review");
}

describe("marking a task done by hand", () => {
  it("unblocks the tasks that wait for it, so the lead can assign them", async () => {
    const app = await open({ checkers: [] });
    const { tools, store } = app;
    await tools.createTask("lead", { title: "Add a search box", description: "UI.", ...spec });
    const first = store.tasks().find((t) => t.title === "Add a search box")!;
    await tools.createTask("lead", { title: "Add search filters", description: "More UI.", ...spec, dependsOn: [first.id] });
    const second = store.tasks().find((t) => t.title === "Add search filters")!;
    expect(second.status).toBe("backlog");
    await buildToReview(app, first.id);

    await tools.markDone(first.id);

    expect(store.task(second.id)!.status).toBe("spec_ready");
    await expect(tools.assignTask("lead", { taskId: second.id, workerName: "Ada" })).resolves.toBeTruthy();
  });

  it("leaves a task waiting while another of its blockers is still open", async () => {
    const app = await open({ checkers: [] });
    const { tools, store } = app;
    await tools.createTask("lead", { title: "Add a search box", description: "UI.", ...spec });
    await tools.createTask("lead", { title: "Add a cart", description: "UI.", ...spec });
    const [box, cart] = ["Add a search box", "Add a cart"].map((title) => store.tasks().find((t) => t.title === title)!);
    await tools.createTask("lead", { title: "Add search filters", description: "More UI.", ...spec, dependsOn: [box!.id, cart!.id] });
    const waiting = store.tasks().find((t) => t.title === "Add search filters")!;
    await buildToReview(app, box!.id);

    await tools.markDone(box!.id);

    expect(store.task(waiting.id)!.status).toBe("backlog");
  });
});

describe("editing a ticket", () => {
  it("is refused: the lead edits its parts instead, and the ticket stays in backlog", async () => {
    const { tools, store } = await open();
    const ticket = await tools.startTicket("PROJ-12: Polish the store.", BRANCH);

    await expect(tools.editTask("lead", { taskId: ticket.id, ...spec })).rejects.toThrow(/is a ticket/);
    expect(store.task(ticket.id)!.status).toBe("backlog");
  });
});

describe("tasks that would wait for each other in a circle", () => {
  it("are refused, however long the circle", async () => {
    const { store, tools } = await open({ checkers: [] });
    for (const title of ["A", "B", "C"]) {
      await tools.createTask("lead", { title, description: "Context.", goal: "It works", acceptance: ["It works"], risk: "low" });
    }
    const [a, b, c] = store.tasks().map((t) => t.id) as [string, string, string];
    await tools.editTask("lead", { taskId: a, dependsOn: [b] });
    await tools.editTask("lead", { taskId: b, dependsOn: [c] });
    await expect(tools.editTask("lead", { taskId: c, dependsOn: [a] })).rejects.toThrow(`${a} already waits for ${c}`);
    expect(store.assignable().map((t) => t.id)).toEqual([c]);
  });
});
