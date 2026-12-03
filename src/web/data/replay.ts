// Replay: the team's recorded events laid out on a timeline you can play and
// scrub. Quiet stretches are squeezed, so a night's work plays in minutes. Pure
// (the cursor only folds events with the same reducer the live UI uses), so it's
// unit-tested without a browser.
import type { HistoryEvent, TeamState } from "../../shared/types.js";
import { applyEvent } from "./reducer.js";

/** Any quiet stretch longer than this plays as this long. */
export const MAX_GAP_MS = 5_000;

export interface Timeline {
  base: TeamState;
  events: HistoryEvent[];
  /** When each event plays: real time, with quiet stretches squeezed to MAX_GAP_MS. */
  marks: number[];
  /** How long the whole replay plays at 1×. */
  length: number;
}

/** The office before anything happened: the same people and repo, no work yet. */
export function startingState(live: TeamState): TeamState {
  return {
    ...live,
    running: false,
    resumed: null,
    agents: live.agents.map((a) => ({ ...a, status: "off", activity: null, taskId: null, branch: null, costUsd: 0, turns: 0, paused: false })),
    tasks: [],
    messages: [],
    actionItems: [],
    log: [],
  };
}

export function timeline(base: TeamState, recorded: HistoryEvent[]): Timeline {
  const events = recorded.map((e, i) => [e, i] as const).sort((a, b) => a[0].at - b[0].at || a[1] - b[1]).map(([e]) => e);
  const marks: number[] = [];
  let t = 0;
  events.forEach((e, i) => {
    if (i > 0) t += Math.min(Math.max(0, e.at - events[i - 1]!.at), MAX_GAP_MS);
    marks.push(t);
  });
  return { base, events, marks, length: t };
}

/** The real time shown at a point in the replay. */
export function clockAt(t: Timeline, ms: number): number {
  const i = lastAt(t, ms);
  if (i < 0) return t.events[0]?.at ?? 0;
  const gap = i + 1 < t.events.length ? t.events[i + 1]!.at - t.events[i]!.at : Infinity;
  return t.events[i]!.at + Math.min(ms - t.marks[i]!, gap);
}

/** Index of the last event at or before `ms`, or -1. */
function lastAt(t: Timeline, ms: number): number {
  let lo = 0;
  let hi = t.marks.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (t.marks[mid]! <= ms) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * The state at any point. Moving forward folds in just the new events;
 * moving back starts again from the beginning.
 */
export class ReplayCursor {
  private state: TeamState;
  private next = 0;
  /** The state every CHECKPOINT_EVERY events, so seeking back doesn't replay from the start. */
  private readonly checkpoints = new Map<number, TeamState>();

  constructor(private readonly t: Timeline) {
    this.state = t.base;
    this.checkpoints.set(0, t.base);
  }

  at(ms: number): TeamState {
    const upTo = lastAt(this.t, ms) + 1;
    if (upTo < this.next) {
      const from = Math.floor(upTo / CHECKPOINT_EVERY) * CHECKPOINT_EVERY;
      this.state = this.checkpoints.get(from) ?? this.t.base;
      this.next = this.checkpoints.has(from) ? from : 0;
    }
    while (this.next < upTo) {
      this.state = applyEvent(this.state, this.t.events[this.next++]!) ?? this.state;
      if (this.next % CHECKPOINT_EVERY === 0) this.checkpoints.set(this.next, this.state);
    }
    return this.state;
  }
}

/** Events between saved states. States are immutable (the reducer copies), so keeping them is safe. */
export const CHECKPOINT_EVERY = 250;

/** "4:05" or "1:02:09". */
export function duration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
