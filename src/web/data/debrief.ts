// The debrief: what happened while you were away, worked out from the team's
// state and a snapshot of your last visit. Pure, so it's unit-tested without a
// browser; the clock is passed in.
import type { ActionItem, Message, Task, TeamState } from "../../shared/types.js";

/** What Cubicle remembers about the last time you looked: when, and each agent's spend and turns then. */
export interface Visit {
  at: number;
  cost: Record<string, number>;
  turns: Record<string, number>;
  /** Tasks ready for you, and done, at the time: "new" means not in these. */
  ready?: string[];
  done?: string[];
}

export interface AgentDebrief {
  id: string;
  name: string;
  turns: number;
  spentUsd: number;
  /** Some of their spend has no price (Codex), so spentUsd is a floor. */
  unknown: boolean;
  /** The summary of their latest turn since then, if they took one. */
  lastSaid: string | null;
}

export interface Debrief {
  since: number;
  now: number;
  /** PRs merged since then. */
  merged: Task[];
  /** Waiting for you to review and merge, with the ones that arrived since then counted. */
  ready: Task[];
  newlyReady: number;
  /** Questions waiting for your answer. */
  questions: ActionItem[];
  /** Agents that hit a problem since then (an error in their log). */
  problems: string[];
  spentUsd: number;
  /** Some of that spend has no price (Codex), so spentUsd is a floor. */
  spentUnknown: boolean;
  /** Agents who took a turn since then. */
  agents: AgentDebrief[];
  /** The lead's latest message to you since then. */
  fromLead: Message | null;
  /** Nothing worth telling you. */
  quiet: boolean;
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

/** Spend never goes backwards in a debrief, even if an agent was replaced. */
const since = (now: number, then: number | undefined) => Math.max(0, now - (then ?? 0));

export function debrief(state: TeamState, visit: Visit, now: number): Debrief {
  const after = (at: number) => at > visit.at;
  // By which tasks were ready or done then, not by update times: PR syncs touch tasks all the time.
  const wasDone = new Set(visit.done ?? []);
  const wasReady = new Set(visit.ready ?? []);
  const merged = state.tasks.filter((t) => t.status === "done" && (visit.done ? !wasDone.has(t.id) : after(t.updatedAt)));
  const ready = state.tasks.filter((t) => t.status === "review");
  const questions = state.actionItems.filter((i) => i.answer === null && !i.dismissed);
  const name = (id: string) => state.agents.find((a) => a.id === id)?.name ?? id;
  // Stuck now, not every failed command along the way (those are routine).
  const problems = state.agents.filter((a) => a.status === "error").map((a) => a.name);
  const agents = state.agents
    .map((a): AgentDebrief => {
      const said = state.log.filter((l) => l.agentId === a.id && l.kind === "result" && after(l.at)).at(-1);
      return {
        id: a.id,
        name: a.name,
        turns: since(a.turns, visit.turns[a.id]),
        spentUsd: since(a.costUsd, visit.cost[a.id]),
        unknown: a.costUnknown === true,
        lastSaid: said?.text ?? null,
      };
    })
    .filter((a) => a.turns > 0 || a.spentUsd > 0);
  const lead = state.agents.find((a) => a.role === "lead");
  const fromLead = state.messages.filter((m) => m.from === lead?.id && m.to === "human" && after(m.at)).at(-1) ?? null;
  const newlyReady = ready.filter((t) => (visit.ready ? !wasReady.has(t.id) : after(t.updatedAt))).length;
  const spentUsd = agents.reduce((sum, a) => sum + a.spentUsd, 0);
  const spentUnknown = agents.some((a) => a.unknown);
  const quiet = merged.length === 0 && newlyReady === 0 && agents.length === 0 && problems.length === 0 && !questions.some((q) => after(q.at));
  return { since: visit.at, now, merged, ready, newlyReady, questions, problems, spentUsd, spentUnknown, agents, fromLead, quiet };
}

/** Opens by itself only after a real absence, and only when there's news. */
export function worthShowing(d: Debrief): boolean {
  return d.now - d.since >= AWAY_MS && !d.quiet;
}

/** "2 h 14 min", "25 min", "under a minute". */
export function awayFor(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h < 48) return rest > 0 ? `${h} h ${rest} min` : `${h} h`;
  return `${Math.round(h / 24)} days`;
}

/** The first line of a summary, short enough for one row. */
export function firstLine(text: string, max = 140): string {
  const line = text.split("\n").find((l) => l.trim().length > 0)?.trim() ?? "";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
