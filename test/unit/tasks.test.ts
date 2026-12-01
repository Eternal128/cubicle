import { describe, expect, it } from "vitest";
import { canTransition, isActive, transition, TransitionError } from "../../src/server/core/tasks.js";
import type { TaskStatus } from "../../src/shared/types.js";

const task = (status: TaskStatus) => ({ id: "task_1", title: "Thing", status });

describe("task state machine", () => {
  it("allows the happy path", () => {
    const path: TaskStatus[] = ["backlog", "assigned", "in_progress", "review", "done"];
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i]!, path[i + 1]!)).toBe(true);
  });

  it("allows rework and reassignment", () => {
    expect(canTransition("review", "in_progress")).toBe(true);
    expect(canTransition("review", "assigned")).toBe(true);
    expect(canTransition("in_progress", "backlog")).toBe(true);
  });

  it("refuses shortcuts with a readable reason", () => {
    expect(() => transition(task("backlog"), "done")).toThrow(TransitionError);
    expect(() => transition(task("backlog"), "review")).toThrow(/can't move to review.*Allowed next: assigned/);
  });

  it("never reopens a done task", () => {
    for (const to of ["backlog", "assigned", "in_progress", "review"] as const) {
      expect(() => transition(task("done"), to)).toThrow(/finished/);
    }
  });

  it("treats staying put as a no-op", () => {
    expect(transition(task("in_progress"), "in_progress")).toBe("in_progress");
  });

  it("knows which statuses keep a worker busy", () => {
    expect(isActive("assigned")).toBe(true);
    expect(isActive("in_progress")).toBe(true);
    expect(isActive("review")).toBe(false);
  });
});
