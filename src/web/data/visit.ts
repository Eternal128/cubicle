// The last time you looked at the office: when, and what was true then. Small
// on purpose: it's all the office loads up front for the debrief, which
// (debrief.ts) loads only when you've been away or ask for it.
import type { TeamState } from "../../shared/types.js";

/** What Cubicle remembers about the last time you looked: when, and each agent's spend and turns then. */
export interface Visit {
  at: number;
  cost: Record<string, number>;
  turns: Record<string, number>;
  /** Tasks ready for you, and done, at the time: "new" means not in these. */
  ready?: string[];
  done?: string[];
}

/** Away at least this long before the debrief opens by itself. */
export const AWAY_MS = 10 * 60_000;

export function visitOf(state: TeamState, now: number): Visit {
  return {
    at: now,
    cost: Object.fromEntries(state.agents.map((a) => [a.id, a.costUsd])),
    turns: Object.fromEntries(state.agents.map((a) => [a.id, a.turns])),
    ready: state.tasks.filter((t) => t.status === "review").map((t) => t.id),
    done: state.tasks.filter((t) => t.status === "done").map((t) => t.id),
  };
}
