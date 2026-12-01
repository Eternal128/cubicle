// What each person is saying right now, for the dialog bubbles: the latest
// thing they said (a text line in their log, or a message they sent), as long
// as it's recent. Pure, so it's unit-tested.
import type { TeamState } from "../../shared/types.js";

export interface Line {
  /** Stable id, so the typewriter restarts only for a new line. */
  id: string;
  text: string;
  at: number;
}

/** How long a bubble stays up. Longer lines stay a little longer. */
export function bubbleMs(text: string): number {
  return Math.min(9000, 3500 + text.length * 40);
}

export const MAX_BUBBLE_CHARS = 120;

export function clipLine(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > MAX_BUBBLE_CHARS ? `${one.slice(0, MAX_BUBBLE_CHARS - 1)}…` : one;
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
    if (now - line.at > bubbleMs(line.text) || now < line.at - 1000) latest.delete(agentId);
  }
  return latest;
}

export interface PlacedBubble {
  id: string;
  x: number;
  /** Where the bubble's bottom (its tail) sits. */
  bottom: number;
  text: string;
}

const BUBBLE_W = 220;
const CHARS_PER_LINE = 30;

/** Roughly how tall a bubble is, in office units. */
export function bubbleHeight(text: string): number {
  return 16 + Math.max(1, Math.ceil(text.length / CHARS_PER_LINE)) * 15;
}

/**
 * Lifts bubbles that would overlap a neighbour's, so two people talking side
 * by side never hide each other's words. Lower bubbles (people nearer the
 * front) keep their place; ones behind them move up. Returns id → bottom.
 */
export function stackBubbles(bubbles: PlacedBubble[]): Map<string, number> {
  const placed: { id: string; left: number; right: number; top: number; bottom: number }[] = [];
  const result = new Map<string, number>();
  for (const b of [...bubbles].sort((a, c) => c.bottom - a.bottom || a.x - c.x)) {
    const h = bubbleHeight(b.text);
    let bottom = b.bottom;
    for (let moved = true; moved; ) {
      moved = false;
      for (const p of placed) {
        const overlapsX = b.x - BUBBLE_W / 2 < p.right && b.x + BUBBLE_W / 2 > p.left;
        const overlapsY = bottom - h < p.bottom && bottom > p.top;
        if (overlapsX && overlapsY) {
          bottom = p.top - 6;
          moved = true;
        }
      }
    }
    placed.push({ id: b.id, left: b.x - BUBBLE_W / 2, right: b.x + BUBBLE_W / 2, top: bottom - h, bottom });
    result.set(b.id, bottom);
  }
  return result;
}
