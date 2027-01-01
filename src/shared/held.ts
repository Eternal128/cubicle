// Whether anyone is on a task. A task can be marked assigned or in progress
// with nobody holding it: you closed its pull request, or its builder left the
// team. Shared, so the server's rules and the board's button agree.
import type { Agent, Task } from "./types.js";

/** Being built on paper, but no agent holds it. */
export function isAbandoned(task: Pick<Task, "id" | "status">, agents: readonly Pick<Agent, "taskId">[]): boolean {
  return (task.status === "assigned" || task.status === "in_progress") && !agents.some((a) => a.taskId === task.id);
}
