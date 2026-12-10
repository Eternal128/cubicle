// updateFromMain (the update_from_main tool): a merge git refuses becomes a plain instruction.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
beforeEach(async () => {
  app = await demoApp();
  await app.tools.createTask("lead", { title: "Fix reminders", description: "Timers.", goal: "Ship it", acceptance: ["It works"], risk: "low" });
  await app.tools.assignTask("lead", { taskId: app.store.tasks()[0]!.id, workerName: "ada" });
});
afterEach(() => app.close());

it("tells the builder to commit first when git won't merge over their changes", async () => {
  const ws = app.workspace as MemoryWorkspace;
  ws.mergeBase = () => Promise.reject(new Error("error: Your local changes to the following files would be overwritten by merge:\n\tsrc/due.js"));
  await expect(app.tools.updateFromMain("ada")).rejects.toThrow(
    "Cubicle couldn't merge main into your branch (error: Your local changes to the following files would be overwritten by merge:). Commit or restore your uncommitted changes first (git status shows them), then try again.",
  );
});

it("doesn't blame uncommitted changes when the fetch itself failed", async () => {
  const ws = app.workspace as MemoryWorkspace;
  ws.mergeBase = () => Promise.reject(new Error("fatal: unable to access 'https://github.com/x/y/': Could not resolve host: github.com"));
  const error = await app.tools.updateFromMain("ada").catch((e: Error) => e);
  expect((error as Error).message).toMatch(/Could not resolve host.*Try again later/);
  expect((error as Error).message).not.toMatch(/uncommitted/);
});

it("is refused for a ticket's part, which builds on the ticket's branch", async () => {
  const task = app.store.tasks()[0]!;
  app.store.updateTask(task.id, { partOf: "task_ticket" });
  await expect(app.tools.updateFromMain("ada")).rejects.toThrow(/part of a ticket/);
});

it("is for builders only", async () => {
  await expect(app.tools.updateFromMain("lead")).rejects.toThrow();
});
