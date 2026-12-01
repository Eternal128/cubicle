// What's being said in the office, as one caption line (like subtitles):
// only the newest line, with who said it, fading after a few seconds. It
// replaces speech bubbles over people's heads, which crowded the office.
// Clicking it opens the speaker's activity, where every line is kept.
import { useEffect, useState } from "react";
import type { TeamState } from "../../shared/types.js";
import { latestLine } from "./dialog.js";

export function Caption({ state, onSelect }: { state: TeamState; onSelect: (agentId: string) => void }) {
  const now = useNow(500);
  const said = latestLine(state, now);
  const who = said ? state.agents.find((a) => a.id === said.agentId) : undefined;
  return (
    <div className="overlay overlay-caption" role="status" aria-live="polite">
      {said && who && (
        <button key={said.line.id} className="caption" onClick={() => onSelect(who.id)} title={`Open ${who.name}'s activity`}>
          <span className="caption-who">
            <span className={`status-dot s-${who.status}`} aria-hidden="true" />
            {who.name}
          </span>
          <span className="caption-text">{said.line.text}</span>
        </button>
      )}
    </div>
  );
}

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}
