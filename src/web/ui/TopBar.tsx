import { useState } from "react";
import type { Task, TeamState } from "../../shared/types.js";
import { api } from "../data/client.js";
import { costUnknown, readyToMerge, totalCost } from "../data/reducer.js";
import type { Connection } from "../data/useTeam.js";
import { useMuted } from "../sound/useSounds.js";
import { REPO_URL, type Route, routeHref } from "./site.js";
import { useTheme } from "./theme.js";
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
          <span
            className="spend"
            title={costUnknown(state) ? "Total model spend. Codex reports tokens, not a price, so its share is unknown" : "Total model spend this session"}
          >
            {spend(totalCost(state), costUnknown(state))}
          </span>
          <button className={`btn ${state.running ? "" : "primary"}`} onClick={toggleTeam} disabled={busy}>
            {state.running ? "Stop team" : "Start team"}
          </button>
          {panelHidden && onShowPanel && (
            <button className="btn show-panel" onClick={onShowPanel} aria-label="Show the side panel (c)" title="Show the side panel (c)">
              Panel
              {panelBadge > 0 && <span className="count count-new">{panelBadge}</span>}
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
          {onOpenHelp && (
            <button className="icon-btn" onClick={onOpenHelp} aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)">
              <span aria-hidden="true">?</span>
            </button>
          )}
          </>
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
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
      </svg>
      <span className="repo-link-text">GitHub</span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
