// The whole team's timeline in one place: what everyone said, did and
// decided, newest first. Filter by person.
import { useState } from "react";
import type { TeamState } from "../../shared/types.js";
import { agentColor } from "../office/colors.js";
import { clock } from "../ui/time.js";
import { Icon } from "../ui/Icon.js";

interface Item {
  id: string;
  at: number;
  who: string;
  text: string;
  kind: "said" | "did" | "problem" | "message";
}

const LIMIT = 200;

export function activityItems(state: TeamState, agentId: string | null): Item[] {
  const name = (id: string) => (id === "human" ? "You" : (state.agents.find((a) => a.id === id)?.name ?? id));
  const items: Item[] = [
    ...state.log
      .filter((e) => e.kind !== "result" && e.kind !== "system" && (!agentId || e.agentId === agentId))
      .map((e): Item => ({ id: e.id, at: e.at, who: name(e.agentId), text: e.text, kind: e.kind === "tool" ? "did" : e.kind === "error" ? "problem" : "said" })),
    ...state.messages
      .filter((m) => !agentId || m.from === agentId || m.to === agentId)
      .map((m): Item => ({ id: m.id, at: m.at, who: `${name(m.from)} → ${name(m.to)}`, text: m.text, kind: "message" })),
  ];
  return items.sort((a, b) => b.at - a.at).slice(0, LIMIT);
}

export function ActivityFeed({ state, onClose }: { state: TeamState; onClose?: () => void }) {
  const [agentId, setAgentId] = useState<string | null>(null);
  const items = activityItems(state, agentId);
  return (
    <section className="feed" aria-labelledby="feed-title">
      <header className="section-head">
        <h2 id="feed-title">Activity</h2>
        <span className="feed-filter">
          <label className="sr-only" htmlFor="feed-who">
            Show
          </label>
          <select id="feed-who" value={agentId ?? ""} onChange={(e) => setAgentId(e.target.value || null)}>
            <option value="">Everyone</option>
            {state.agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close activity (Esc)">
              <Icon name="x" />
            </button>
          )}
        </span>
      </header>
      <ol className="feed-list">
        {items.length === 0 && <li className="muted small">Nothing yet. Everything the team does shows up here.</li>}
        {items.map((item) => (
          <li key={item.id} className={`feed-item f-${item.kind}`}>
            <time>{clock(item.at)}</time>
            <span className="feed-who">
              <span className="chip-dot" style={{ background: agentColor(item.who.split(" →")[0] ?? "") }} />
              {item.who}
            </span>
            <span className="feed-text">{item.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
