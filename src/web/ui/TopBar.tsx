import { useState } from "react";
import type { TeamState } from "../../shared/types.js";
import { api } from "../data/client.js";
import { openQuestions, readyToMerge, totalCost } from "../data/reducer.js";
import type { Connection } from "../data/useTeam.js";
import { useMuted } from "../sound/useSounds.js";
import { useTheme } from "./theme.js";
import { usd } from "./time.js";

export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 3 28 9.5v13L16 29 4 22.5v-13z" className="logo-cube" />
      <path d="M4 9.5 16 16l12-6.5M16 16v13" className="logo-edge" />
      <circle cx="16" cy="11" r="2.6" className="logo-dot" />
    </svg>
  );
}

export function TopBar({
  state,
  connection,
  onOpenBoard,
  onOpenSettings,
  onReplay,
  replaying = false,
}: {
  state: TeamState;
  connection: Connection;
  onOpenBoard?: () => void;
  onOpenSettings?: () => void;
  onReplay?: () => void;
  replaying?: boolean;
}) {
  const [theme, toggleTheme] = useTheme();
  const [muted, toggleSound] = useMuted();
  const [busy, setBusy] = useState(false);
  const questions = openQuestions(state).length;
  const ready = readyToMerge(state).length;

  const toggleTeam = async () => {
    setBusy(true);
    await (state.running ? api.stop() : api.start());
    setBusy(false);
  };

  return (
    <header className="topbar">
      <div className="brand">
        <Logo />
        <span className="wordmark">{state.officeName || "Cubicle"}</span>
        <span className="repo" title="Repository">
          {state.repoName}
        </span>
        {state.demo && (
          <span className="badge-demo" title="A simulated team on a made-up repo. No API calls, no cost.">
            Demo
          </span>
        )}
      </div>

      <div className="topbar-right">
        <span className={`conn conn-${connection}`} title={connection === "live" ? "Live" : connection === "offline" ? "Disconnected" : "Connecting…"}>
          <span className="conn-dot" />
          {connection === "live" ? "Live" : connection === "offline" ? "Offline" : "Connecting"}
        </span>
        {questions > 0 && (
          <a className="needs-you" href="#actions-title">
            {questions} {questions === 1 ? "question" : "questions"} for you
          </a>
        )}
        {ready > 0 && (
          <button className="ready-pill" onClick={onOpenBoard} title="Approved, green and conflict-free: yours to merge on GitHub">
            {ready} ready to merge
          </button>
        )}
        <span className="spend" title="Total model spend this session">
          {usd(totalCost(state))}
        </span>
        <button className={`btn ${state.running ? "" : "primary"}`} onClick={toggleTeam} disabled={busy}>
          {state.running ? "Stop team" : "Start team"}
        </button>
        {onReplay && (
          <button
            className="icon-btn"
            onClick={onReplay}
            aria-pressed={replaying}
            aria-label={replaying ? "Back to live (r)" : "Replay the session (r)"}
            title={replaying ? "Back to live (r)" : "Replay (r)"}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12a8 8 0 1 0 2.4-5.7" />
              <path d="M4 4v4h4" />
              <path d="M10.5 9v6l4.5-3z" />
            </svg>
          </button>
        )}
        <button className="icon-btn" onClick={toggleSound} aria-label={muted ? "Turn sound on" : "Mute sound"} title="Sound (m)" aria-pressed={!muted}>
          {muted ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9h4l5-4v14l-5-4H4z" />
              <path d="M17 9l5 6M22 9l-5 6" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9h4l5-4v14l-5-4H4z" />
              <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
            </svg>
          )}
        </button>
        {onOpenSettings && (
          <button className="icon-btn" onClick={onOpenSettings} aria-label="Settings (,)" title="Settings (,)">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
            </svg>
          </button>
        )}
        <button className="icon-btn" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title="Theme (t)">
          {theme === "dark" ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z" />
            </svg>
          )}
        </button>
      </div>
    </header>
  );
}
