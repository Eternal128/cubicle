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
  /** The speaker's x: the tail points here. */
  x: number;
  /** Where the bubble's bottom (its tail) would sit, just above the speaker's name tag. */
  bottom: number;
  text: string;
  /** When the line was said: older bubbles keep their place, newer ones move. */
  at: number;
}

export interface BubbleBox {
  /** The bubble's centre, kept inside the office. */
  cx: number;
  bottom: number;
  /** Where the tail sits, relative to the bubble's centre. */
  tail: number;
}

export const BUBBLE_W = 220;
const PAD_X = 20; // padding and border, left and right
const CHAR_W = 6.4; // the pixel font at 11.5px, on average
const LINE_H = 15;
const GAP = 6;
const EDGE = 6;
/** More than this many people talking at once is noise: only the newest lines show. */
export const MAX_BUBBLES = 3;

/** Roughly how wide a bubble is, in office units. */
export function bubbleWidth(text: string): number {
  return Math.min(BUBBLE_W, Math.ceil(PAD_X + text.length * CHAR_W));
}

/** Roughly how tall a bubble is, in office units. */
export function bubbleHeight(text: string): number {
  const lines = Math.max(1, Math.ceil((text.length * CHAR_W) / (BUBBLE_W - PAD_X)));
  return 16 + lines * LINE_H;
}

/**
 * Places every bubble: inside the office (nudged in from the edges, with the
 * tail still pointing at the speaker), never overlapping another, and stable
 * (a bubble already up keeps its place; a newer one moves out of its way).
 * Only the newest few show, and one that can't fit is left out.
 */
export function layoutBubbles(bubbles: PlacedBubble[], officeWidth: number): Map<string, BubbleBox> {
  const placed: { left: number; right: number; top: number; bottom: number }[] = [];
  const result = new Map<string, BubbleBox>();
  const newest = [...bubbles].sort((a, b) => b.at - a.at || a.id.localeCompare(b.id)).slice(0, MAX_BUBBLES);
  for (const b of newest.reverse()) {
    const w = bubbleWidth(b.text);
    const h = bubbleHeight(b.text);
    const cx = Math.min(Math.max(b.x, EDGE + w / 2), officeWidth - EDGE - w / 2);
    let bottom = b.bottom;
    for (let moved = true; moved; ) {
      moved = false;
      for (const p of placed) {
        const overlapsX = cx - w / 2 < p.right + GAP && cx + w / 2 > p.left - GAP;
        const overlapsY = bottom - h < p.bottom + GAP && bottom > p.top - GAP;
        if (overlapsX && overlapsY) {
          bottom = p.top - GAP;
          moved = true;
        }
      }
    }
    if (bottom - h < EDGE) continue; // no room left above: skip it rather than cover someone else's
    const reach = w / 2 - 10;
    result.set(b.id, { cx, bottom, tail: Math.min(Math.max(b.x - cx, -reach), reach) });
    placed.push({ left: cx - w / 2, right: cx + w / 2, top: bottom - h, bottom });
  }
  return result;
}
