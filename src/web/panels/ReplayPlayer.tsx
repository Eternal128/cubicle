// The replay player: loads the recorded history, plays it at a chosen speed,
// and hands the app the team as it was at each moment. A strip under the top
// bar: play or pause, speed, a scrubber, and the way back to live. Loaded only
// when you start a replay, so the office doesn't carry it.
import pause from "@phosphor-icons/core/regular/pause.svg?raw";
import play from "@phosphor-icons/core/regular/play.svg?raw";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TeamState } from "../../shared/types.js";
import { api } from "../data/client.js";
import { clockAt, duration, ReplayCursor, startingState, timeline, type Timeline } from "../data/replay.js";
import { SvgIcon } from "../ui/Icon.js";
import "./replay.css";

/** What the office shows while replaying: the team at that moment, and the real time then. */
export interface ReplayFrame {
  state: TeamState;
  clock: number;
}

export const SPEEDS = [1, 4, 16, 64] as const;
const TICK_MS = 100;
/** How far one notch of the scrubber moves, in replay time. */
const STEP_MS = 100;
/** "05:30:12": replays move second by second. */
const clockText = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export function ReplayPlayer({
  live,
  waiting,
  onFrame,
  onClose,
}: {
  live: TeamState;
  /** Questions and PRs waiting on you now, on the live team. */
  waiting: number;
  onFrame: (frame: ReplayFrame | null) => void;
  onClose: () => void;
}) {
  const [line, setLine] = useState<Timeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(4);
  // The office as it is when you press replay: the same people, no work yet.
  const startRef = useRef(live);

  useEffect(() => {
    let gone = false;
    void api.history().then((events) => {
      if (gone) return; // closed while loading
      if (!events) return setError("Couldn't load the history. Is Cubicle still running?");
      if (events.length === 0) return setError("Nothing to replay yet. Give the team some work, then come back.");
      setLine(timeline(startingState(startRef.current), events));
      setPlaying(true);
    });
    return () => {
      gone = true;
    };
  }, []);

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

  const cursor = useMemo(() => (line ? new ReplayCursor(line) : null), [line]);
  const state = cursor ? cursor.at(ms) : null;
  const clock = line ? clockAt(line, ms) : 0;
  useEffect(() => onFrame(state ? { state, clock } : null), [state, clock, onFrame]);
  useEffect(() => () => onFrame(null), [onFrame]);

  const togglePlay = () => {
    if (!line) return;
    if (!playing && ms >= line.length) setMs(0); // at the end: play again from the start
    setPlaying((p) => !p);
  };
  const toggleRef = useRef(togglePlay);
  toggleRef.current = togglePlay;

  // Space plays or pauses, unless you're typing or on a control that uses Space itself.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(e.target.tagName)) return;
      e.preventDefault();
      toggleRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const length = line?.length ?? 0;
  return (
    <div className="replay-bar" role="region" aria-label="Replay">
      <span className="replay-badge">Replay</span>
      {error ? (
        <span className="replay-note">{error}</span>
      ) : !line ? (
        <span className="replay-note">Loading the history…</span>
      ) : (
        <>
          <button className="icon-btn" onClick={togglePlay} aria-label={playing ? "Pause (Space)" : "Play (Space)"}>
            <SvgIcon svg={playing ? pause : play} />
          </button>
          <input
            className="replay-scrub"
            type="range"
            min={0}
            max={Math.max(1, length)}
            step={STEP_MS}
            value={ms}
            // The browser rounds the value to a whole step, so the last step's worth of events
            // could never be reached: within one step of the end counts as the end.
            onChange={(e) => {
              const to = Number(e.target.value);
              setMs(to + STEP_MS > length ? length : Math.max(0, to));
            }}
            aria-label="Position in the replay"
            aria-valuetext={`${clockText(clock)}, ${duration(ms)} of ${duration(length)}`}
          />
          <span className="replay-time">
            <strong>{clockText(clock)}</strong>
            <span className="muted">
              {" "}
              {duration(ms)} / {duration(length)}
            </span>
          </span>
          <span className="replay-speeds" role="group" aria-label="Speed">
            {SPEEDS.map((s) => (
              <button key={s} className="replay-speed" aria-pressed={speed === s} onClick={() => setSpeed(s)}>
                {s}×
              </button>
            ))}
          </span>
        </>
      )}
      {waiting > 0 && (
        <span className="replay-live" role="status">
          {waiting} waiting for you now
        </span>
      )}
      <button className="btn small primary replay-back" onClick={onClose}>
        Back to live
      </button>
    </div>
  );
}
