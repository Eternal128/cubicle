// Panels that open on demand load in their own chunks, so the office shows up
// sooner. Once the office is on screen, preloadPanels() fetches them while the
// browser is idle, so opening one is still instant. The skeletons match each
// panel's frame, so nothing jumps when the real panel arrives.
import { lazy } from "react";

const load = {
  // Questions and plans: on the way to the first plan, so preloading has them ready well before it's asked.
  needs: () => import("./ActionItems.js"),
  team: () => import("./TeamList.js"),
  board: () => import("../board/TaskBoard.js"),
  activity: () => import("./ActivityFeed.js"),
  debrief: () => import("./Debrief.js"),
  costs: () => import("./CostsPanel.js"),
  replay: () => import("./ReplayPlayer.js"),
  issues: () => import("./IssuePicker.js"),
  extras: () => import("./Extras.js"),
  settings: () => import("./SettingsModal.js"),
  drawer: () => import("./AgentDrawer.js"),
  mergeCase: () => import("./MergeCase.js"),
};

export const ActionItems = lazy(() => load.needs().then((m) => ({ default: m.ActionItems })));
export const TeamList = lazy(() => load.team().then((m) => ({ default: m.TeamList })));
export const TaskBoard = lazy(() => load.board().then((m) => ({ default: m.TaskBoard })));
export const ActivityFeed = lazy(() => load.activity().then((m) => ({ default: m.ActivityFeed })));
export const DebriefCard = lazy(() => load.debrief().then((m) => ({ default: m.DebriefCard })));
export const ReplayPlayer = lazy(() => load.replay().then((m) => ({ default: m.ReplayPlayer })));
export const CostsPanel = lazy(() => load.costs().then((m) => ({ default: m.CostsPanel })));
export const IssuePicker = lazy(() => load.issues().then((m) => ({ default: m.IssuePicker })));
export const DebugPanel = lazy(() => load.extras().then((m) => ({ default: m.DebugPanel })));
export const ShortcutHelp = lazy(() => load.extras().then((m) => ({ default: m.ShortcutHelp })));
export const SettingsModal = lazy(() => load.settings().then((m) => ({ default: m.SettingsModal })));
export const Welcome = lazy(() => load.settings().then((m) => ({ default: m.Welcome })));
export const MergeCase = lazy(() => load.mergeCase().then((m) => ({ default: m.MergeCase })));
export const AgentDrawer = lazy(() => load.drawer().then((m) => ({ default: m.AgentDrawer })));

let preloaded = false;

/** Fetch every panel's chunk when the browser is next idle. Safe to call more than once. */
export function preloadPanels(): void {
  if (preloaded || typeof window === "undefined") return;
  preloaded = true;
  const run = () => {
    for (const fetchChunk of Object.values(load)) {
      // A failed preload is harmless: opening the panel tries again.
      fetchChunk().catch(() => {});
    }
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
}

/** Placeholder lines in the shape of a panel's header and rows. */
export function PanelSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton" role="status" aria-label="Loading">
      <span className="skeleton-line skeleton-title" />
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skeleton-line" style={{ width: `${92 - ((i * 17) % 40)}%` }} />
      ))}
    </div>
  );
}

/** The drawer's frame, empty, while AgentDrawer loads. */
export function DrawerSkeleton() {
  return (
    <aside className="drawer" aria-busy="true">
      <PanelSkeleton rows={6} />
    </aside>
  );
}

/** A modal's frame, empty, while its content loads. */
export function ModalSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className="modal-backdrop">
      <section className={`modal ${className}`.trim()} aria-busy="true">
        <PanelSkeleton rows={5} />
      </section>
    </div>
  );
}
