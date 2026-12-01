// What the work cost: total, per merged PR, per task (with turns and time
// taken) and per agent against their budget.
import { useEffect, useState } from "react";
import { TASK_COLUMNS, type TeamState } from "../../shared/types.js";
import { api } from "../data/client.js";
import { costSummary, took } from "../data/costs.js";
import { agentColor } from "../office/colors.js";
import { usd } from "../ui/time.js";

const statusLabel = (status: string) => TASK_COLUMNS.find((c) => c.status === status)?.label ?? status;

export function CostsPanel({ state, onClose }: { state: TeamState; onClose: () => void }) {
  const [budget, setBudget] = useState<number | null>(null);
  useEffect(() => {
    void api.getSettings().then((s) => setBudget(s?.agentBudgetUsd ?? null));
  }, []);
  const c = costSummary(state, Date.now());

  return (
    <section className="costs" aria-labelledby="costs-title">
      <header className="section-head">
        <h2 id="costs-title">Costs</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close costs (Esc)">
          ×
        </button>
      </header>

      <dl className="costs-stats">
        <div>
          <dt>Total</dt>
          <dd>{usd(c.totalUsd)}</dd>
        </div>
        <div>
          <dt>Per merged PR</dt>
          <dd>{c.perMergedUsd === null ? "–" : usd(c.perMergedUsd)}</dd>
          <span className="muted small">{c.merged === 1 ? "1 merged" : `${c.merged} merged`}</span>
        </div>
        <div>
          <dt>Planning and coordination</dt>
          <dd>{usd(c.otherUsd)}</dd>
          <span className="muted small">the lead, and turns between tasks</span>
        </div>
      </dl>

      <div className="costs-cols">
        <section aria-labelledby="costs-tasks">
          <h3 id="costs-tasks">By task</h3>
          {c.tasks.length === 0 ? (
            <p className="muted small">No tasks yet.</p>
          ) : (
            <table className="costs-table">
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col">Who</th>
                  <th scope="col" className="num">
                    Turns
                  </th>
                  <th scope="col" className="num">
                    Took
                  </th>
                  <th scope="col" className="num">
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {c.tasks.map((t) => (
                  <tr key={t.id}>
                    <th scope="row">
                      {t.title}
                      <span className="muted small"> · {statusLabel(t.status)}</span>
                    </th>
                    <td>{t.who ?? "–"}</td>
                    <td className="num">{t.turns}</td>
                    <td className="num">{t.tookMs === null ? "–" : took(t.tookMs)}</td>
                    <td className="num">{usd(t.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section aria-labelledby="costs-agents">
          <h3 id="costs-agents">By agent{budget !== null && <span className="muted small"> · budget {usd(budget)} each</span>}</h3>
          <ul className="costs-agents">
            {c.agents.map((a) => {
              const share = budget ? Math.min(1, a.costUsd / budget) : 0;
              return (
                <li key={a.id}>
                  <span className="who">
                    <span className="chip-dot" style={{ background: agentColor(a.name) }} />
                    {a.name}
                    {a.lead && <span className="muted small"> lead</span>}
                  </span>
                  <span className="num">{usd(a.costUsd)}</span>
                  {budget !== null && (
                    <span
                      className={`costs-bar${share >= 0.8 ? " near" : ""}`}
                      role="meter"
                      aria-label={`${a.name}: ${usd(a.costUsd)} of ${usd(budget)}`}
                      aria-valuemin={0}
                      aria-valuemax={budget}
                      aria-valuenow={a.costUsd}
                    >
                      <span style={{ width: `${Math.round(share * 100)}%` }} />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <p className="muted small costs-note">From Claude Code's own report after each turn. A turn counts toward the task its agent was working on.</p>
    </section>
  );
}
