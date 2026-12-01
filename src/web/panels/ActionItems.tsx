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

  const send = async (text: string) => {
    setBusy(true);
    const problem = await api.answer(item.id, text);
    setBusy(false);
    setError(problem);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (answer.trim()) await send(answer.trim());
  };
  const options = item.options ?? [];

  return (
    <li className="action">
      <div className="msg-head">
        <span className="who">
          <span className="chip-dot" style={{ background: agentColor(agent?.name ?? "") }} />
          {agent?.name ?? item.agentId} asks
        </span>
        <span className="muted small">{timeAgo(item.at)}</span>
      </div>
      <p className="question" id={`question-${item.id}`}>
        {item.question}
      </p>
      {options.length > 0 && (
        // Like a question card in Claude Code: pick an answer with one click (or its number key), or type your own below.
        <ol
          className="choices"
          aria-labelledby={`question-${item.id}`}
          onKeyDown={(e) => {
            const picked = options[Number(e.key) - 1];
            if (picked && !busy) {
              e.preventDefault();
              void send(picked.label);
            }
          }}
        >
          {options.map((o, i) => (
            <li key={o.label}>
              <button type="button" className={`choice${o.recommended ? " recommended" : ""}`} disabled={busy} onClick={() => void send(o.label)}>
                <span className="choice-num" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="choice-text">
                  <span className="choice-label">
                    {o.label}
                    {o.recommended && <span className="choice-tag">Recommended</span>}
                  </span>
                  {o.description && <span className="choice-desc">{o.description}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <form className="answer" onSubmit={submit}>
        <label className="sr-only" htmlFor={`answer-${item.id}`}>
          Your answer to {agent?.name}
        </label>
        <input
          id={`answer-${item.id}`}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder={options.length > 0 ? "Or type an answer…" : "Your answer…"}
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
