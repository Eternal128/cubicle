import { type FormEvent, useState } from "react";
import type { ActionItem, Agent } from "../../shared/types.js";
import { api } from "../data/client.js";
import { agentColor } from "../office/colors.js";
import { timeAgo } from "../ui/time.js";

/** Questions agents are waiting on. Shown first, because work is blocked until they're answered. */
export function ActionItems({ items, agents }: { items: ActionItem[]; agents: Agent[] }) {
  if (items.length === 0) return null;
  return (
    <section className="panel actions" aria-labelledby="actions-title">
      <header className="section-head">
        <h2 id="actions-title">
          Needs you <span className="pill">{items.length}</span>
        </h2>
        <span className="muted">The team is waiting on these</span>
      </header>
      <ul className="action-list">
        {items.map((item) => (
          <ActionCard key={item.id} item={item} agent={agents.find((a) => a.id === item.agentId)} />
        ))}
      </ul>
    </section>
  );
}

function ActionCard({ item, agent }: { item: ActionItem; agent: Agent | undefined }) {
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!answer.trim()) return;
    setBusy(true);
    const problem = await api.answer(item.id, answer.trim());
    setBusy(false);
    setError(problem);
  };

  return (
    <li className="action">
      <div className="msg-head">
        <span className="who">
          <span className="chip-dot" style={{ background: agentColor(agent?.name ?? "") }} />
          {agent?.name ?? item.agentId} asks
        </span>
        <span className="muted small">{timeAgo(item.at)}</span>
      </div>
      <p className="question">{item.question}</p>
      <form className="answer" onSubmit={submit}>
        <label className="sr-only" htmlFor={`answer-${item.id}`}>
          Your answer to {agent?.name}
        </label>
        <input
          id={`answer-${item.id}`}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="Your answer…"
          maxLength={4000}
          autoComplete="off"
        />
        <button className="btn primary" disabled={!answer.trim() || busy}>
          Answer
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={busy}
          title="Close it without answering; the agent goes with its best judgment"
          onClick={async () => {
            setBusy(true);
            setError(await api.dismiss(item.id));
            setBusy(false);
          }}
        >
          Dismiss
        </button>
      </form>
      {error && <p className="error small">{error}</p>}
    </li>
  );
}
