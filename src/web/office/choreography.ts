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
import type { Places, Spot } from "./paths.js";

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

/** Everyone with a desk on the team floor, in seat order: the builders, then QA, then the reviewer. */
export function deskAgents(agents: Agent[]): Agent[] {
  return [...agents.filter((a) => a.role === "worker"), ...agents.filter((a) => a.role === "qa"), ...agents.filter((a) => a.role === "reviewer")];
}

/** Where an agent belongs when it has no errand: its desk, or the sofa when free. */
export function homeFor(agent: Agent, state: TeamState): Place {
  if (agent.role === "lead" || !state.running) return { kind: "desk" };
  const free = agent.taskId === null && (agent.status === "idle" || agent.status === "off");
  if (!free) return { kind: "desk" };
  const desks = deskAgents(state.agents);
  return { kind: "sofa", index: Math.max(0, desks.findIndex((w) => w.id === agent.id)) % 3 };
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
    // QA picks it up from the review table.
    const qaNow = task.checks?.find((c) => c.gate === "qa")?.status;
    const qaBefore = before?.checks?.find((c) => c.gate === "qa")?.status;
    const qa = next.agents.find((a) => a.role === "qa");
    if (qa && qaNow === "running" && qaBefore !== "running") errands.push({ agentId: qa.id, to: { kind: "tray" }, dwellMs: 1000 });
    // So does the reviewer, when it's their turn.
    const reviewNow = task.checks?.find((c) => c.gate === "review")?.status;
    const reviewBefore = before?.checks?.find((c) => c.gate === "review")?.status;
    const reviewer = next.agents.find((a) => a.role === "reviewer");
    if (reviewer && reviewNow === "running" && reviewBefore !== "running") errands.push({ agentId: reviewer.id, to: { kind: "tray" }, dwellMs: 1000 });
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
