// The replay player: play or pause, speed, a scrubber, and the way back to
// the live office.
import { duration } from "../data/replay.js";
import { SPEEDS, type ReplayControl } from "../data/useReplay.js";
/** How far one notch of the scrubber moves, in replay time. */
const STEP_MS = 100;
/** "05:30:12": replays move second by second. */
const clockText = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export function ReplayBar({ replay, waiting = 0 }: { replay: ReplayControl; waiting?: number }) {
  const { loading, error, playing, ms, length, speed } = replay;
  return (
    <div className="overlay replay-bar" role="region" aria-label="Replay">
      <span className="replay-badge">Replay</span>
      {loading ? (
        <span className="muted">Loading the history…</span>
      ) : error ? (
        <span className="replay-error">{error}</span>
      ) : (
        <>
          <button className="icon-btn replay-play" onClick={replay.togglePlay} aria-label={playing ? "Pause" : "Play"}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M7 4.5v15l12-7.5z" />}
            </svg>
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
              replay.seek(to + STEP_MS > length ? length : to);
            }}
            aria-label="Position in the replay"
            aria-valuetext={`${clockText(replay.clock)}, ${duration(ms)} of ${duration(length)}`}
          />
          <span className="replay-time">
            <strong>{clockText(replay.clock)}</strong>
            <span className="muted">
              {" "}
              {duration(ms)} / {duration(length)}
            </span>
          </span>
          <span className="replay-speeds" role="group" aria-label="Speed">
            {SPEEDS.map((s) => (
              <button key={s} className="replay-speed" aria-pressed={speed === s} onClick={() => replay.setSpeed(s)}>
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
      <button className="btn small primary" onClick={replay.stop}>
        Back to live
      </button>
    </div>
  );
}
