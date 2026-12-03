// Small extras: the keyboard shortcut list, and a debug view of the live
// state for anyone curious how Cubicle works inside.
import { useEffect, useRef } from "react";
import type { TeamState } from "../../shared/types.js";
import { Icon } from "../ui/Icon.js";

export const SHORTCUTS: [string, string][] = [
  ["/", "Type to the lead"],
  ["c", "Show or hide the chat"],
  ["b", "Task board"],
  ["a", "Activity feed"],
  ["w", "What happened since you last caught up"],
  ["$", "What the work cost"],
  ["r", "Replay the session (Space plays or pauses)"],
  ["1–9", "Open an agent (1 is the lead)"],
  ["+ / − / 0", "Zoom in, out, fit"],
  ["Arrows", "Move around when zoomed in"],
  ["t", "Light or dark"],
  ["m", "Sound on or off"],
  [",", "Settings"],
  ["d", "Debug view"],
  ["Esc", "Close"],
];

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), []);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="help-title" onClick={(e) => e.stopPropagation()}>
        <header className="section-head">
          <h2 id="help-title">Keyboard shortcuts</h2>
          <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close (Esc)">
            <Icon name="x" />
          </button>
        </header>
        <dl className="shortcuts">
          {SHORTCUTS.map(([key, what]) => (
            <div key={key}>
              <dt>
                <kbd>{key}</kbd>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export function DebugPanel({ state, onClose }: { state: TeamState; onClose: () => void }) {
  const counts = `${state.agents.length} agents · ${state.tasks.length} tasks · ${state.messages.length} messages · ${state.log.length} log lines`;
  return (
    <section aria-labelledby="debug-title">
      <header className="section-head">
        <h2 id="debug-title">Debug: live state</h2>
        <span className="board-actions">
          <span className="muted">{counts}</span>
          <button className="btn small" onClick={() => void navigator.clipboard?.writeText(JSON.stringify(state, null, 2))}>
            Copy JSON
          </button>
          <button className="icon-btn" onClick={onClose} aria-label="Close debug (Esc)">
            <Icon name="x" />
          </button>
        </span>
      </header>
      <pre className="debug-json">{JSON.stringify({ ...state, log: state.log.slice(-30) }, null, 2)}</pre>
    </section>
  );
}
