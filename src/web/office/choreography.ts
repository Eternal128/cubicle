// Who walks where, decided from what just happened. Pure: it compares the
// previous and next team state and returns errands, so it's unit-tested and
// the animation layer only has to move people along routes.
//
//   new task            → the lead walks to the whiteboard to write it up
//   task assigned       → the lead walks over to that worker's cubicle
//   pull request opened → the worker carries it to the review tray
//   review feedback     → the worker goes back to the tray to collect it
//   message A → B       → A walks over to B's desk
//   free worker         → takes a break on the sofa until the next task
import { CHECKERS, isChecker } from "../../shared/checkers.js";
import type { Agent, TeamState } from "../../shared/types.js";
import { type Places, SOFA_SEATS, type Spot } from "./paths.js";

export type Place =
  | { kind: "desk" }
  | { kind: "sofa"; index: number }
  | { kind: "whiteboard" }
  | { kind: "tray" }
  | { kind: "visit"; agentId: string };

export interface Errand {
  agentId: string;
  to: Place;
  /** How long to stay there before walking back. */
  dwellMs: number;
}

export function samePlace(a: Place, b: Place): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Everyone with a desk, in seat order: the builders on the team floor, then each checker in their room (in check order). */
export function deskAgents(agents: Agent[]): Agent[] {
  return [...agents.filter((a) => a.role === "worker"), ...CHECKERS.flatMap((c) => agents.filter((a) => a.role === c.role))];
}

/** Where an agent belongs when it has no errand: its desk, or the sofa when free. */
export function homeFor(agent: Agent, state: TeamState): Place {
  // The lead and the checkers stay in their own rooms; free builders take a break on the sofa.
  if (agent.role === "lead" || isChecker(agent.role) || !state.running) return { kind: "desk" };
  const isFree = (a: Agent) => a.taskId === null && (a.status === "idle" || a.status === "off");
  if (!isFree(agent)) return { kind: "desk" };
  return { kind: "sofa", index: sofaSeats(state.agents.filter((a) => a.role === "worker").map((w) => (w.id === agent.id ? agent : w)).filter(isFree), state).get(agent.id) ?? 0 };
}

export function errandsBetween(prev: TeamState | null, next: TeamState): Errand[] {
  if (!prev) return [];
  const errands: Errand[] = [];
  const lead = next.agents.find((a) => a.role === "lead");
  const isAgent = (id: string) => next.agents.some((a) => a.id === id);

  for (const task of next.tasks) {
    const before = prev.tasks.find((t) => t.id === task.id);
    if (!before && lead) errands.push({ agentId: lead.id, to: { kind: "whiteboard" }, dwellMs: 700 });
    if (task.status === "assigned" && task.assigneeId && (before?.status !== "assigned" || before.assigneeId !== task.assigneeId) && lead) {
      errands.push({ agentId: lead.id, to: { kind: "visit", agentId: task.assigneeId }, dwellMs: 1100 });
    }
    const handedIn = (status: string | undefined) => status === "review" || status === "checks";
    // Sent back (review feedback, QA): the builder collects it from the review table.
    if (task.status === "in_progress" && handedIn(before?.status) && task.assigneeId) {
      errands.push({ agentId: task.assigneeId, to: { kind: "tray" }, dwellMs: 1000 });
    }
    // Built: the builder drops it on the review table.
    if (handedIn(task.status) && before && !handedIn(before.status) && task.assigneeId) {
      errands.push({ agentId: task.assigneeId, to: { kind: "tray" }, dwellMs: 900 });
    }
    // Each checker picks it up from the review table when it's their turn.
    for (const c of CHECKERS) {
      const now = task.checks?.find((s) => s.gate === c.gate)?.status;
      const was = before?.checks?.find((s) => s.gate === c.gate)?.status;
      const who = next.agents.find((a) => a.role === c.role);
      if (who && now === "running" && was !== "running") errands.push({ agentId: who.id, to: { kind: "tray" }, dwellMs: 1000 });
    }
  }

  const seen = new Set(prev.messages.map((m) => m.id));
  for (const message of next.messages) {
    if (seen.has(message.id) || !isAgent(message.from) || !isAgent(message.to)) continue;
    errands.push({ agentId: message.from, to: { kind: "visit", agentId: message.to }, dwellMs: 900 });
  }

  // Several new tasks at once: one trip to the whiteboard is enough.
  return errands.filter((e, i) => i === 0 || !(e.agentId === errands[i - 1]!.agentId && samePlace(e.to, errands[i - 1]!.to)));
}

/** Turns a Place into a spot on the floor for a given agent. */
export function resolve(place: Place, agentId: string, state: TeamState, p: Places): Spot | null {
  const desks = deskAgents(state.agents);
  const index = (id: string) => desks.findIndex((w) => w.id === id);
  const lead = state.agents.find((a) => a.role === "lead");
  switch (place.kind) {
    case "desk":
      return agentId === lead?.id ? p.leadDesk : (p.workerDesks[index(agentId)] ?? null);
    case "sofa":
      return p.sofa[place.index] ?? p.sofa[0] ?? null;
    case "whiteboard":
      return p.whiteboard;
    case "tray":
      return p.tray;
    case "visit":
      if (place.agentId === lead?.id) return p.leadVisit;
      return p.visit[index(place.agentId)] ?? null;
  }
}

/**
 * Who sits where on the sofa. Each worker has their own seat (by their place in
 * the team), so nobody gets up when someone else leaves. If it's taken, they
 * take the first free one; with every seat taken, they share their own.
 */
export function sofaSeats(free: Agent[], state: TeamState): Map<string, number> {
  const order = state.agents.filter((a) => a.role === "worker").map((a) => a.id);
  const taken = new Set<number>();
  const seats = new Map<string, number>();
  for (const w of [...free].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))) {
    const own = Math.max(0, order.indexOf(w.id)) % SOFA_SEATS;
    const open = [own, ...Array.from({ length: SOFA_SEATS }, (_, i) => i)].find((i) => !taken.has(i));
    const seat = open ?? own;
    taken.add(seat);
    seats.set(w.id, seat);
  }
  return seats;
}

