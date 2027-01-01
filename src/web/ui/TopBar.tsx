import { useState } from "react";
import type { Task, TeamState } from "../../shared/types.js";
import { api } from "../data/client.js";
import { costUnknown, readyToMerge, totalCost } from "../data/reducer.js";
import type { Connection } from "../data/useTeam.js";
import { useMuted } from "../sound/useSounds.js";
import { REPO_URL, type Route, routeHref } from "./site.js";
import { useTheme } from "./theme.js";
import { Icon } from "./Icon.js";
import { spend } from "./time.js";

export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 3 28 9.5v13L16 29 4 22.5v-13z" className="logo-cube" />
      <path d="M4 9.5 16 16l12-6.5M16 16v13" className="logo-edge" />
      <circle cx="16" cy="11" r="2.6" className="logo-dot" />
    </svg>
  );
}

/** The run in a few words: "2 building, 1 in checks". Only what's happening now; done work isn't news. */
export function runSummary(tasks: Pick<Task, "status">[]): string {
  const count = (statuses: Task["status"][]) => tasks.filter((t) => statuses.includes(t.status)).length;
  const parts = [
    [count(["backlog", "spec_ready"]), "planned"],
    [count(["assigned", "in_progress"]), "building"],
    [count(["checks"]), "in checks"],
    [count(["review"]), "ready for you"],
  ] as const;
  const live = parts.filter(([n]) => n > 0).map(([n, label]) => `${n} ${label}`);
  if (live.length > 0) return live.join(", ");
  return tasks.length > 0 ? `${tasks.length} done` : "No tasks yet";
}

export function TopBar({
  state,
  connection,
  panelHidden = false,
  panelBadge = 0,
  onShowPanel,
  onOpenBoard,
  onOpenSettings,
  onOpenHelp,
  onCatchUp,
  onOpenCosts,
  onReplay,
  onProblem,
  replaying = false,
  site,
}: {
  state: TeamState;
  connection: Connection;
  /** The side panel is hidden: offer a button to bring it back, with what's waiting in it. */
  panelHidden?: boolean;
  panelBadge?: number;
  onShowPanel?: () => void;
  onOpenBoard?: () => void;
  onOpenSettings?: () => void;
  onOpenHelp?: () => void;
  /** Opens what happened since you last caught up. */
  onCatchUp?: () => void;
  /** The spend opens what the work cost. */
  onOpenCosts?: () => void;
  /** Replays the session in the office, or goes back to live. */
  onReplay?: () => void;
  /** Starting or stopping the team failed, and why. Null once it works. */
  onProblem?: (problem: string | null) => void;
  replaying?: boolean;
  /** Only on the hosted demo: its pages (the office and the blog), and a way to Cubicle's repo that's always there. */
  site?: { route: Route };
}) {
  const [theme, toggleTheme] = useTheme();
  const [muted, toggleSound] = useMuted();
  const [busy, setBusy] = useState(false);
  const ready = readyToMerge(state).length;
  const reading = site !== undefined && site.route.page !== "office";

  const toggleTeam = async () => {
    setBusy(true);
    onProblem?.(await (state.running ? api.stop() : api.start()));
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
        {site && <SiteNav route={site.route} />}
      </div>

      {/* The team's controls belong to the office; reading the blog, they'd only be noise. */}
      {!reading && (
        <div className="topbar-run" aria-live="polite">
          <span className={`conn conn-${connection}`} title={connection === "live" ? "Live" : connection === "offline" ? "Disconnected" : "Connecting…"}>
            <span className="conn-dot" />
            {connection === "live" ? "Live" : connection === "offline" ? "Offline" : "Connecting"}
          </span>
          <span className="run-summary">{runSummary(state.tasks)}</span>
        </div>
      )}

      <div className="topbar-right">
        {!reading && (
          <>
            {ready > 0 && (
              <button className="ready-pill" onClick={onOpenBoard} title="Approved, green and conflict-free: yours to merge on GitHub">
                {ready} ready to merge
              </button>
            )}
            {onOpenCosts ? (
              <button
                className="spend spend-btn"
                onClick={onOpenCosts}
                title={costUnknown(state) ? "What the work cost ($). Codex reports tokens, not a price, so its share is unknown" : "What the work cost ($)"}
                aria-label={`Costs: ${spend(totalCost(state), costUnknown(state))} spent ($)`}
              >
                {spend(totalCost(state), costUnknown(state))}
              </button>
            ) : (
              <span
                className="spend"
                title={costUnknown(state) ? "Total model spend. Codex reports tokens, not a price, so its share is unknown" : "Total model spend this session"}
              >
                {spend(totalCost(state), costUnknown(state))}
              </span>
            )}
            <button
              className={`btn run-btn ${state.running ? "" : "primary"}`}
              onClick={toggleTeam}
              disabled={busy}
              aria-label={state.running ? "Stop team" : "Start team"}
            >
              <Icon name={state.running ? "stop" : "play"} />
              <span className="btn-label">{state.running ? "Stop team" : "Start team"}</span>
            </button>
            {onCatchUp && (
              <button className="icon-btn" onClick={onCatchUp} aria-haspopup="dialog" aria-label="Catch up: what happened since you last looked (w)" title="Catch up (w)">
                <Icon name="catch-up" />
              </button>
            )}
            {onReplay && (
              <button
                className="icon-btn"
                onClick={onReplay}
                aria-pressed={replaying}
                aria-label={replaying ? "Back to live (r)" : "Replay the session (r)"}
                title={replaying ? "Back to live (r)" : "Replay (r)"}
              >
                <Icon name="replay" />
              </button>
            )}
            {panelHidden && onShowPanel && (
              <button className="btn show-panel" onClick={onShowPanel} aria-label="Show the side panel (c)" title="Show the side panel (c)">
                <Icon name="sidebar" />
                Panel
                {panelBadge > 0 && <span className="count count-new">{panelBadge}</span>}
              </button>
            )}
            <button className="icon-btn" onClick={toggleSound} aria-label={muted ? "Turn sound on" : "Mute sound"} title="Sound (m)" aria-pressed={!muted}>
              <Icon name={muted ? "speaker-slash" : "speaker-high"} />
            </button>
            {onOpenSettings && (
              <button className="icon-btn" onClick={onOpenSettings} aria-label="Settings (,)" title="Settings (,)">
                <Icon name="gear" />
              </button>
            )}
            {onOpenHelp && (
              <button className="icon-btn help-btn" onClick={onOpenHelp} aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)">
                <Icon name="question" />
              </button>
            )}
          </>
        )}
        <button className="icon-btn" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title="Theme (t)">
          <Icon name={theme === "dark" ? "sun" : "moon"} />
        </button>
        {site && <RepoLink />}
      </div>
    </header>
  );
}

/** The site's pages, as tabs. Links, so they can open in a new tab and the back button works. */
function SiteNav({ route }: { route: Route }) {
  const onBlog = route.page !== "office";
  return (
    <nav className="site-nav" aria-label="Site">
      <a href={routeHref({ page: "office" })} aria-current={onBlog ? undefined : "page"}>
        Office
      </a>
      <a href={routeHref({ page: "blog" })} aria-current={onBlog ? "page" : undefined}>
        Blog
      </a>
    </nav>
  );
}

/** Cubicle on GitHub. The demo note links there too, but it can be closed; this stays. */
function RepoLink() {
  return (
    <a className="btn repo-link" href={REPO_URL} target="_blank" rel="noreferrer" title="Cubicle on GitHub">
      <Icon name="github" />
      <span className="repo-link-text">GitHub</span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
