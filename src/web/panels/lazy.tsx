// Panels that open on demand load in their own chunks, so the office shows up
// sooner. Once the office is on screen, preloadPanels() fetches them while the
// browser is idle, so opening one is still instant. The skeletons match each
// panel's frame, so nothing jumps when the real panel arrives.
import { type ComponentType, lazy } from "react";
import { ErrorBoundary } from "../ui/ErrorBoundary.js";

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

/** A panel that loads when it's first shown. If it can't, it says so in its own place and the office stays up. */
function panel<P extends object>(as: "window" | "panel", fetchPanel: () => Promise<ComponentType<P>>): ComponentType<P> {
  const Panel = lazy<ComponentType<P>>(() => fetchPanel().then((component) => ({ default: component })));
  return function LazyPanel(props: P) {
    const onClose = "onClose" in props && typeof props.onClose === "function" ? () => (props.onClose as () => void)() : undefined;
    return (
      <ErrorBoundary as={as} onClose={onClose}>
        <Panel {...props} />
      </ErrorBoundary>
    );
  };
}

export const ActionItems = panel("panel", () => load.needs().then((m) => m.ActionItems));
export const TeamList = panel("panel", () => load.team().then((m) => m.TeamList));
export const TaskBoard = panel("panel", () => load.board().then((m) => m.TaskBoard));
export const ActivityFeed = panel("panel", () => load.activity().then((m) => m.ActivityFeed));
export const DebriefCard = panel("window", () => load.debrief().then((m) => m.DebriefCard));
export const ReplayPlayer = panel("panel", () => load.replay().then((m) => m.ReplayPlayer));
export const CostsPanel = panel("panel", () => load.costs().then((m) => m.CostsPanel));
export const IssuePicker = panel("panel", () => load.issues().then((m) => m.IssuePicker));
export const DebugPanel = panel("panel", () => load.extras().then((m) => m.DebugPanel));
export const ShortcutHelp = panel("window", () => load.extras().then((m) => m.ShortcutHelp));
export const SettingsModal = panel("window", () => load.settings().then((m) => m.SettingsModal));
export const Welcome = panel("window", () => load.settings().then((m) => m.Welcome));
export const MergeCase = panel("window", () => load.mergeCase().then((m) => m.MergeCase));
export const AgentDrawer = panel("window", () => load.drawer().then((m) => m.AgentDrawer));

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
