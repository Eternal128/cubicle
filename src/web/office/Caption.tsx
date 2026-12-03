// What's being said in the office, as one caption line (like subtitles):
// only the newest line, with who said it, fading after a few seconds. It
// replaces speech bubbles over people's heads, which crowded the office.
// Clicking it opens the speaker's activity, where every line is kept.
//
// The button is never swapped out while it has keyboard focus (it keeps its
// last line until focus leaves), and the announcement for screen readers is a
// separate status line, so a new line never pulls focus away.
import { useEffect, useRef, useState } from "react";
import type { TeamState } from "../../shared/types.js";
import { latestLine, type Line } from "./dialog.js";

export function Caption({ state, onSelect, clock }: { state: TeamState; onSelect: (agentId: string) => void; clock?: number }) {
  // A replay passes its own clock, so lines show when they were said in the replay, not now.
  const realNow = useNow(500);
  const now = clock ?? realNow;
  const [focused, setFocused] = useState(false);
  const kept = useRef<{ agentId: string; line: Line } | null>(null);
  const latest = latestLine(state, now);
  if (latest || !focused) kept.current = latest;
  const said = latest ?? (focused ? kept.current : null);
  const who = said ? state.agents.find((a) => a.id === said.agentId) : undefined;
  return (
    <div className="overlay overlay-caption">
      <span className="sr-only" role="status" aria-live="polite">
        {latest && who ? `${who.name}: ${latest.line.text}` : ""}
      </span>
      {said && who && (
        <button
          className="caption"
          onClick={() => onSelect(who.id)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-label={`${who.name} said: ${said.line.text}. Open ${who.name}'s activity.`}
        >
          <span className="caption-who">
            <span className={`status-dot s-${who.status}`} aria-hidden="true" />
            {who.name}
          </span>
          <span key={said.line.id} className="caption-text">
            {said.line.text}
          </span>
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
