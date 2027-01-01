import { type FormEvent, useState } from "react";
import { type ActionItem, type Agent, PLAN_KEEP, type Task } from "../../shared/types.js";
import { api } from "../data/client.js";
import { agentColor } from "../office/colors.js";
import { timeAgo } from "../ui/time.js";

/** Questions agents are waiting on. Shown first, because work is blocked until they're answered. */
export function ActionItems({ items, agents, tasks }: { items: ActionItem[]; agents: Agent[]; tasks: Task[] }) {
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
          <ActionCard
            key={item.id}
            item={item}
            agent={agents.find((a) => a.id === item.agentId)}
            planned={item.plan ? item.plan.taskIds.flatMap((id) => tasks.filter((t) => t.id === id)) : []}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * What picking a choice sends. On a plan card, Keep planning with words in
 * the box sends those words: they're the change to make, and the label alone
 * would throw them away.
 */
export function choiceAnswer(item: Pick<ActionItem, "plan">, label: string, typed: string): string {
  return item.plan && label === PLAN_KEEP && typed.trim() ? typed.trim() : label;
}

/** The choice a number key picks. With Cmd, Ctrl or Alt it's the browser's key (Cmd+1 is the first tab), never an answer. */
export function choiceForKey<T>(key: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean }, choices: T[]): T | undefined {
  return key.metaKey || key.ctrlKey || key.altKey ? undefined : choices[Number(key.key) - 1];
}

function ActionCard({ item, agent, planned }: { item: ActionItem; agent: Agent | undefined; planned: Task[] }) {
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
          {agent?.name ?? item.agentId} {item.plan ? "has a plan" : "asks"}
        </span>
        <span className="muted small">{timeAgo(item.at)}</span>
      </div>
      <p className="question" id={`question-${item.id}`}>
        {item.question}
      </p>
      {planned.length > 0 && (
        // The plan itself, like Claude Code shows before you accept one: what each task is, in order.
        <ol className="plan-tasks" aria-label="The plan">
          {planned.map((t) => (
            <li key={t.id}>
              <span className="plan-title">{t.title}</span>
              {t.spec?.goal && <span className="plan-goal">{t.spec.goal}</span>}
            </li>
          ))}
        </ol>
      )}
      {options.length > 0 && (
        // Like a question card in Claude Code: pick an answer with one click (or its number key), or type your own below.
        <ol
          className="choices"
          aria-labelledby={`question-${item.id}`}
          onKeyDown={(e) => {
            const picked = choiceForKey(e, options);
            if (picked && !busy) {
              e.preventDefault();
              void send(choiceAnswer(item, picked.label, answer));
            }
          }}
        >
          {options.map((o, i) => (
            <li key={o.label}>
              <button type="button" className={`choice${o.recommended ? " recommended" : ""}`} disabled={busy} onClick={() => void send(choiceAnswer(item, o.label, answer))}>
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
          placeholder={item.plan ? "Or say what to change…" : item.escalation || item.blockedPorts ? "Or say what to change, and it goes back…" : options.length > 0 ? "Or type an answer…" : "Your answer…"}
          maxLength={4000}
          autoComplete="off"
        />
        <button className="btn primary" disabled={!answer.trim() || busy}>
          Answer
        </button>
        {!item.plan && !item.escalation && !item.blockedPorts && (
          // A plan has no Dismiss: nothing starts until it's started or changed. Nor does a check waiting on you: the task waits on the answer.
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
        )}
      </form>
      {error && <p className="error small">{error}</p>}
    </li>
  );
}
