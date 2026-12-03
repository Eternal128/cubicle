// What the work cost: per task, per agent, and per merged PR. Pure, from the
// team state (each task's cost is the sum of the turns of everyone who held
// it, as their runtime reported them), so it's unit-tested without a browser.
import { checker, isChecker } from "../../shared/checkers.js";
import type { Role, Task, TaskStatus, TeamState } from "../../shared/types.js";

export interface TaskCost {
  id: string;
  title: string;
  status: TaskStatus;
  who: string | null;
  costUsd: number;
  /** Some of its turns ran on a runtime that reports no price (Codex), so the real cost is higher. */
  unknown: boolean;
  /** The same cost, split by who spent it: the builder and each checker. */
  byRole: Partial<Record<Role, number>>;
  turns: number;
  /** From first being worked on to done (or to now, while it's still going). Null if never started. */
  tookMs: number | null;
}

export interface AgentCost {
  id: string;
  name: string;
  lead: boolean;
  costUsd: number;
  unknown: boolean;
  turns: number;
}

export interface CostSummary {
  totalUsd: number;
  /** Some of the spend has no price (Codex), so the total is a floor. */
  unknown: boolean;
  tasks: TaskCost[];
  agents: AgentCost[];
  merged: number;
  /** Average cost of a merged task, or null before the first merge. */
  perMergedUsd: number | null;
  perMergedUnknown: boolean;
  /** The lead's planning and coordination, and any turn that wasn't on a task. */
  otherUsd: number;
}

const cents = (usd: number) => Math.round(usd * 100) / 100;

export function costSummary(state: TeamState, now: number): CostSummary {
  const name = (id: string | null) => (id ? (state.agents.find((a) => a.id === id)?.name ?? id) : null);
  const took = (t: Task) => (t.startedAt === undefined ? null : (t.doneAt ?? now) - t.startedAt);
  const tasks = state.tasks
    .map(
      (t): TaskCost => ({
        id: t.id,
        title: t.title,
        status: t.status,
        who: name(t.assigneeId),
        costUsd: t.costUsd ?? 0,
        unknown: t.costUnknown === true,
        byRole: t.costByRole ?? {},
        turns: t.turns ?? 0,
        tookMs: took(t),
      }),
    )
    .sort((a, b) => b.costUsd - a.costUsd || a.title.localeCompare(b.title));
  const agents = state.agents.map((a) => ({ id: a.id, name: a.name, lead: a.role === "lead", costUsd: a.costUsd, unknown: a.costUnknown === true, turns: a.turns }));
  const onTeam = new Set(state.agents.map((a) => a.id));
  const onTasks = tasks.reduce((sum, t) => sum + t.costUsd, 0);
  // Workers removed in Settings take their spend off the team, but their tasks still cost it.
  const byFormer = state.tasks.filter((t) => t.assigneeId && !onTeam.has(t.assigneeId)).reduce((sum, t) => sum + (t.costUsd ?? 0), 0);
  const totalUsd = agents.reduce((sum, a) => sum + a.costUsd, 0) + byFormer;
  const done = tasks.filter((t) => t.status === "done");
  return {
    totalUsd: cents(totalUsd),
    unknown: agents.some((a) => a.unknown) || tasks.some((t) => t.unknown),
    tasks,
    agents,
    merged: done.length,
    perMergedUsd: done.length > 0 ? cents(done.reduce((sum, t) => sum + t.costUsd, 0) / done.length) : null,
    perMergedUnknown: done.some((t) => t.unknown),
    otherUsd: cents(Math.max(0, totalUsd - onTasks)),
  };
}

const roleName = (role: Role) => (role === "worker" ? "Builder" : role === "lead" ? "Lead" : isChecker(role) ? checker(role).title : role);

/** "Builder $0.42 · QA tester $0.10 · Code reviewer $0.05", biggest first. Empty when nobody's spent anything yet. */
export function splitByRole(byRole: Partial<Record<Role, number>>, usd: (n: number) => string): string {
  return (Object.entries(byRole) as [Role, number][])
    .filter(([, cost]) => cost > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([role, cost]) => `${roleName(role)} ${usd(cost)}`)
    .join(" · ");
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
