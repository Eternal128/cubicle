// The task state machine. Every status change in Cubicle goes through
// `transition`, so a task can never jump from backlog straight to done or
// reopen silently.
//
//   backlog → spec_ready → assigned → in_progress → checks → review → done
//   (waiting)  (specced)                            (QA…)    (you)
//
// plus the way back: reassigning, checks or reviews sending work back to the
// builder, and a closed PR going back to assigned. A part of a ticket goes
// from in progress straight to done: Cubicle folded it into the ticket's
// branch, and the ticket as a whole goes through checks and review.
//
// A ticket itself waits in the backlog while its parts are built, then moves
// on like any task once Cubicle has assembled it.
import { checker, isChecker } from "../../shared/checkers.js";
import type { Agent, Task, TaskStatus } from "../../shared/types.js";

const ALLOWED: Record<TaskStatus, readonly TaskStatus[]> = {
  backlog: ["spec_ready"],
  spec_ready: ["assigned", "backlog"],
  assigned: ["in_progress", "checks", "review", "spec_ready"],
  in_progress: ["checks", "review", "assigned", "spec_ready", "done"], // done: a part folded into its ticket
  checks: ["review", "in_progress", "assigned", "done"], // in_progress: a check sent it back; done: you merged it anyway
  review: ["done", "assigned", "in_progress"], // in_progress: review feedback went back to the author
  done: [],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED[from].includes(to);
}

export class TransitionError extends Error {}

/** Returns the status change, or throws a sentence an agent can act on. */
export function transition(task: Pick<Task, "id" | "status" | "title">, to: TaskStatus): TaskStatus {
  if (task.status === to) return to;
  if (!canTransition(task.status, to)) {
    throw new TransitionError(
      `Task ${task.id} ("${task.title}") is ${label(task.status)}; it can't move to ${label(to)}.` +
        (task.status === "done" ? " It's finished." : ` Allowed next: ${ALLOWED[task.status].map(label).join(", ")}.`),
    );
  }
  return to;
}

export function label(status: TaskStatus): string {
  return status === "spec_ready" ? "spec ready" : status === "review" ? "ready for review" : status.replace("_", " ");
}

/**
 * Is this agent the one who should be working on the task it holds right now?
 * A builder while it's being built; a checker while its own check is running,
 * except when Cubicle is running QA's tests and there's nothing for QA to do.
 */
export function isWorkingOn(agent: Pick<Agent, "id" | "role" | "taskId">, task: Task): boolean {
  if (agent.taskId !== task.id) return false;
  if (!isChecker(agent.role)) return isActive(task.status);
  const { gate } = checker(agent.role);
  return task.status === "checks" && !task.qaRun && !!task.checks?.some((c) => c.gate === gate && c.status === "running");
}

/** True while a worker is on the task. */
export function isActive(status: TaskStatus): boolean {
  return status === "assigned" || status === "in_progress";
}
