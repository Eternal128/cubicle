// Replay's player: loads the recorded history, plays it at a chosen speed,
// and hands the app the state at the current point.
import { useEffect, useMemo, useRef, useState } from "react";
import type { TeamState } from "../../shared/types.js";
import { api } from "./client.js";
import { clockAt, ReplayCursor, startingState, timeline, type Timeline } from "./replay.js";

export const SPEEDS = [1, 4, 16, 64] as const;
const TICK_MS = 100;

export interface ReplayControl {
  /** Replaying (or loading, or saying why it can't). */
  open: boolean;
  loading: boolean;
  error: string | null;
  /** The team as it was at this point, or null when not replaying. */
  state: TeamState | null;
  /** The real time at this point. */
  clock: number;
  ms: number;
  length: number;
  playing: boolean;
  speed: number;
  start(): void;
  stop(): void;
  togglePlay(): void;
  seek(ms: number): void;
  setSpeed(speed: number): void;
}

export function useReplay(live: TeamState | null): ReplayControl {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [line, setLine] = useState<Timeline | null>(null);
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(4);
  const liveRef = useRef(live);
  liveRef.current = live;
  const cursor = useMemo(() => (line ? new ReplayCursor(line) : null), [line]);
  // Bumped by stop(): a history that arrives after you've closed replay is dropped.
  const request = useRef(0);

  useEffect(() => {
    if (!playing || !line) return;
    const timer = setInterval(() => {
      setMs((m) => {
        const next = Math.min(line.length, m + TICK_MS * speed);
        if (next >= line.length) setPlaying(false);
        return next;
      });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, speed, line]);

  const start = async () => {
    const now = liveRef.current;
    if (!now || loading) return;
    const mine = ++request.current;
    setOpen(true);
    setLoading(true);
    setError(null);
    const events = await api.history();
    if (mine !== request.current) return; // closed (or restarted) while loading
    setLoading(false);
    if (!events) return setError("Couldn't load the history. Is Cubicle still running?");
    if (events.length === 0) return setError("Nothing to replay yet. Give the team some work, then come back.");
    setLine(timeline(startingState(now), events));
    setMs(0);
    setPlaying(true);
  };

  return {
    open,
    loading,
    error,
    state: open && cursor ? cursor.at(ms) : null,
    clock: line ? clockAt(line, ms) : 0,
    ms,
    length: line?.length ?? 0,
    playing,
    speed,
    start: () => void start(),
    stop: () => {
      request.current++;
      setLoading(false);
      setOpen(false);
      setLine(null);
      setPlaying(false);
      setError(null);
    },
    togglePlay: () => {
      if (!line) return;
      if (!playing && ms >= line.length) setMs(0); // at the end: play again from the start
      setPlaying((p) => !p);
    },
    seek: (to) => setMs(Math.max(0, Math.min(line?.length ?? 0, to))),
    setSpeed,
  };
}
