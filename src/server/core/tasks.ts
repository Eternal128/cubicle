// The task state machine. Every status change in Cubicle goes through
// `transition`, so a task can never jump from backlog straight to done or
// reopen silently.
//
//   backlog → assigned → in_progress → review → done
//                ↑            │          │
//                └────────────┴──────────┘   (reassign, or changes requested)
import type { Task, TaskStatus } from "../../shared/types.js";

const ALLOWED: Record<TaskStatus, readonly TaskStatus[]> = {
  backlog: ["assigned"],
  assigned: ["in_progress", "review", "backlog"],
  in_progress: ["review", "assigned", "backlog"],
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
  return status.replace("_", " ");
}

/** True while a worker is on the task. */
export function isActive(status: TaskStatus): boolean {
  return status === "assigned" || status === "in_progress";
}
