import { describe, expect, it } from "vitest";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";

describe("how long a task took", () => {
  it("starts the clock when work starts, even if the PR comes first, and stops it when done", () => {
    const store = Store.load(initialState("shop", 1, false), null);
    const task = store.addTask("Add search", "x");
    store.updateTask(task.id, { status: "assigned", assigneeId: "ada" });
    expect(store.task(task.id)!.startedAt).toBeUndefined();
    store.updateTask(task.id, { status: "review" }); // opened the PR without saying "in progress"
    const started = store.task(task.id)!.startedAt;
    expect(started).toBeTypeOf("number");
    store.updateTask(task.id, { status: "in_progress" }); // review feedback: the clock doesn't restart
    expect(store.task(task.id)!.startedAt).toBe(started);
    store.updateTask(task.id, { status: "review" });
    store.updateTask(task.id, { status: "done" });
    expect(store.task(task.id)!.doneAt).toBeGreaterThanOrEqual(started!);
  });
});
