// What people are saying right now: the latest thing each one said (a text
// line in their log, or a message they sent), as long as it's recent. The
// office shows only the newest of these, as one caption line, and marks the
// speaker's name tag; nothing floats over anyone's head. Pure, so it's
// unit-tested.
import type { TeamState } from "../../shared/types.js";

export interface Line {
  /** Stable id, so the typewriter restarts only for a new line. */
  id: string;
  text: string;
  at: number;
}

/** How long a line stays up. Longer lines stay a little longer. */
export function lineMs(text: string): number {
  return Math.min(9000, 3500 + text.length * 40);
}

export const MAX_LINE_CHARS = 140;

export function clipLine(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > MAX_LINE_CHARS ? `${one.slice(0, MAX_LINE_CHARS - 1)}…` : one;
}

/** The line each agent is saying at `now`, if any. */
export function currentLines(state: TeamState, now: number): Map<string, Line> {
  const latest = new Map<string, Line>();
  const consider = (agentId: string, line: Line) => {
    const prev = latest.get(agentId);
    if (!prev || line.at >= prev.at) latest.set(agentId, line);
  };
  for (const entry of state.log) {
    if (entry.kind === "text") consider(entry.agentId, { id: entry.id, text: clipLine(entry.text), at: entry.at });
  }
  const agents = new Set(state.agents.map((a) => a.id));
  for (const message of state.messages) {
    if (agents.has(message.from)) consider(message.from, { id: message.id, text: clipLine(message.text), at: message.at });
  }
  for (const [agentId, line] of latest) {
    if (now - line.at > lineMs(line.text) || now < line.at - 1000) latest.delete(agentId);
  }
  return latest;
}

/** The newest line anyone is saying at `now`: the one the caption shows. */
export function latestLine(state: TeamState, now: number): { agentId: string; line: Line } | null {
  let best: { agentId: string; line: Line } | null = null;
  for (const [agentId, line] of currentLines(state, now)) {
    if (!best || line.at > best.line.at || (line.at === best.line.at && line.id > best.line.id)) best = { agentId, line };
  }
  return best;
}
