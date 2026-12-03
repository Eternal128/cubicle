import { describe, expect, it } from "vitest";
import { canTransition, isActive, transition, TransitionError } from "../../src/server/core/tasks.js";
import type { TaskStatus } from "../../src/shared/types.js";

const task = (status: TaskStatus) => ({ id: "task_1", title: "Thing", status });

describe("task state machine", () => {
  it("allows the happy path", () => {
    const path: TaskStatus[] = ["backlog", "spec_ready", "assigned", "in_progress", "checks", "review", "done"];
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i]!, path[i + 1]!)).toBe(true);
  });

  it("allows rework and reassignment", () => {
    expect(canTransition("review", "in_progress")).toBe(true);
    expect(canTransition("review", "assigned")).toBe(true);
    expect(canTransition("in_progress", "spec_ready")).toBe(true);
    expect(canTransition("checks", "in_progress")).toBe(true); // a check sent it back
    expect(canTransition("in_progress", "review")).toBe(true); // nothing to check: straight to you
  });

  it("refuses shortcuts with a readable reason", () => {
    expect(() => transition(task("backlog"), "done")).toThrow(TransitionError);
    expect(() => transition(task("backlog"), "assigned")).toThrow(/can't move to assigned.*Allowed next: spec ready/);
    expect(() => transition(task("spec_ready"), "review")).toThrow(/spec ready; it can't move to ready for review/);
  });

  it("lets a part of a ticket go straight to done once it's folded in, and nothing else skip ahead", () => {
    expect(canTransition("in_progress", "done")).toBe(true);
    expect(canTransition("assigned", "done")).toBe(false);
    expect(canTransition("spec_ready", "done")).toBe(false);
  });

  it("never reopens a done task", () => {
    for (const to of ["backlog", "spec_ready", "assigned", "in_progress", "checks", "review"] as const) {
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
