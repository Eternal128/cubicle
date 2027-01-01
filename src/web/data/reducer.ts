// Applies server events to the UI's copy of the team state. Pure, so it's
// unit-tested without a browser. Upserts keep order stable and never
// duplicate, even if an event arrives twice after a reconnect.
import type { ServerEvent, TeamState } from "../../shared/types.js";

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

function append<T extends { id: string }>(list: T[], item: T, max: number): T[] {
  if (list.some((x) => x.id === item.id)) return list;
  const next = [...list, item];
  return next.length > max ? next.slice(next.length - max) : next;
}

export function applyEvent(state: TeamState | null, event: ServerEvent): TeamState | null {
  if (event.type === "snapshot") return event.state;
  if (!state) return state;
  switch (event.type) {
    case "agent":
      return { ...state, agents: upsert(state.agents, event.agent) };
    case "task":
      return { ...state, tasks: upsert(state.tasks, event.task) };
    case "task_removed":
      return { ...state, tasks: state.tasks.filter((t) => t.id !== event.taskId) };
    case "message":
      // New messages append; a delivery update (Sent → Seen) replaces the old copy.
      return {
        ...state,
        messages: state.messages.some((m) => m.id === event.message.id)
          ? upsert(state.messages, event.message)
          : append(state.messages, event.message, 300),
      };
    case "action":
      return { ...state, actionItems: upsert(state.actionItems, event.item) };
    case "log":
      return { ...state, log: append(state.log, event.entry, 500) };
    case "team":
      return { ...state, running: event.running };
  }
}

/** Total model spend across the team, in USD. */
export function totalCost(state: TeamState): number {
  return state.agents.reduce((sum, a) => sum + a.costUsd, 0);
}

/** Is part of the team's spend unknown? (Codex agents report tokens, not dollars.) */
export function costUnknown(state: TeamState): boolean {
  return state.agents.some((a) => a.costUnknown === true);
}

/** Pull requests with nothing blocking them: approved (or no review needed), green, no conflicts. */
export function readyToMerge(state: TeamState) {
  return state.tasks.filter((t) => t.status === "review" && t.pr?.ready);
}

/**
 * Messages to you after the last one you saw. By id, not by counting: the
 * list is capped, so its length stands still while messages keep coming. If
 * the one you saw has dropped off the top, everything left is newer.
 */
export function unreadSince(messages: TeamState["messages"], seenId: string | null): number {
  const seen = messages.findLastIndex((m) => m.id === seenId);
  return messages.slice(seen + 1).filter((m) => m.to === "human").length;
}

export function openQuestions(state: TeamState) {
  return state.actionItems.filter((i) => i.answer === null);
}
