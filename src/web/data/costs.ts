// What the work cost: per task, per agent, and per merged PR. Pure, from the
// team state (each task's cost is the sum of its agents' turns, as Claude
// Code reported them), so it's unit-tested without a browser.
import type { Task, TaskStatus, TeamState } from "../../shared/types.js";

export interface TaskCost {
  id: string;
  title: string;
  status: TaskStatus;
  who: string | null;
  costUsd: number;
  turns: number;
  /** From first being worked on to done (or to now, while it's still going). Null if never started. */
  tookMs: number | null;
}

export interface AgentCost {
  id: string;
  name: string;
  lead: boolean;
  costUsd: number;
  turns: number;
}

export interface CostSummary {
  totalUsd: number;
  tasks: TaskCost[];
  agents: AgentCost[];
  merged: number;
  /** Average cost of a merged task, or null before the first merge. */
  perMergedUsd: number | null;
  /** The lead's planning and coordination, and any turn that wasn't on a task. */
  otherUsd: number;
}

const cents = (usd: number) => Math.round(usd * 100) / 100;

export function costSummary(state: TeamState, now: number): CostSummary {
  const name = (id: string | null) => (id ? (state.agents.find((a) => a.id === id)?.name ?? id) : null);
  const took = (t: Task) => (t.startedAt === undefined ? null : (t.doneAt ?? now) - t.startedAt);
  const tasks = state.tasks
    .map((t): TaskCost => ({ id: t.id, title: t.title, status: t.status, who: name(t.assigneeId), costUsd: t.costUsd ?? 0, turns: t.turns ?? 0, tookMs: took(t) }))
    .sort((a, b) => b.costUsd - a.costUsd || a.title.localeCompare(b.title));
  const agents = state.agents.map((a) => ({ id: a.id, name: a.name, lead: a.role === "lead", costUsd: a.costUsd, turns: a.turns }));
  const onTeam = new Set(state.agents.map((a) => a.id));
  const onTasks = tasks.reduce((sum, t) => sum + t.costUsd, 0);
  // Workers removed in Settings take their spend off the team, but their tasks still cost it.
  const byFormer = state.tasks.filter((t) => t.assigneeId && !onTeam.has(t.assigneeId)).reduce((sum, t) => sum + (t.costUsd ?? 0), 0);
  const totalUsd = agents.reduce((sum, a) => sum + a.costUsd, 0) + byFormer;
  const done = tasks.filter((t) => t.status === "done");
  return {
    totalUsd: cents(totalUsd),
    tasks,
    agents,
    merged: done.length,
    perMergedUsd: done.length > 0 ? cents(done.reduce((sum, t) => sum + t.costUsd, 0) / done.length) : null,
    otherUsd: cents(Math.max(0, totalUsd - onTasks)),
  };
}

/** "45 s", "12 min", "2 h 5 min". */
export function took(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 > 0 ? `${h} h ${m % 60} min` : `${h} h`;
}
