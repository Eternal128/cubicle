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
import type { Agent, TeamState } from "../../shared/types.js";
import { LOUNGE_SPOTS, type Places, type Spot } from "./paths.js";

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

/** Where an agent belongs when it has no errand: its desk, or the sofa when free. */
export function homeFor(agent: Agent, state: TeamState): Place {
  if (agent.role === "lead" || !state.running) return { kind: "desk" };
  const isFree = (a: Agent) => a.taskId === null && (a.status === "idle" || a.status === "off");
  if (!isFree(agent)) return { kind: "desk" };
  // Spots go in order among the people who are free right now, so two never share
  // a seat while another is empty.
  const free = state.agents.filter((a) => a.role === "worker").map((w) => (w.id === agent.id ? agent : w)).filter(isFree);
  return { kind: "sofa", index: Math.max(0, free.findIndex((w) => w.id === agent.id)) % LOUNGE_SPOTS };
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
    if (task.status === "in_progress" && before?.status === "review" && task.assigneeId) {
      errands.push({ agentId: task.assigneeId, to: { kind: "tray" }, dwellMs: 1000 });
    }
    if (task.status === "review" && before && before.status !== "review" && task.assigneeId) {
      errands.push({ agentId: task.assigneeId, to: { kind: "tray" }, dwellMs: 900 });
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
  const workers = state.agents.filter((a) => a.role === "worker");
  const index = (id: string) => workers.findIndex((w) => w.id === id);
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
