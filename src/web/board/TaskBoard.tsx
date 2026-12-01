import { useState } from "react";
import type { Agent, Task } from "../../shared/types.js";
import { TASK_COLUMNS } from "../../shared/types.js";
import { api } from "../data/client.js";
import { agentColor } from "../office/colors.js";
import { timeAgo } from "../ui/time.js";

export function TaskBoard({ tasks, agents, onSelectAgent }: { tasks: Task[]; agents: Agent[]; onSelectAgent: (id: string) => void }) {
  return (
    <section className="board" aria-labelledby="board-title">
      <header className="section-head">
        <h2 id="board-title">Task board</h2>
        <span className="muted">One task, one branch, one pull request</span>
      </header>
      <div className="columns">
        {TASK_COLUMNS.map((col) => {
          const items = tasks.filter((t) => t.status === col.status).sort((a, b) => b.updatedAt - a.updatedAt);
          return (
            <div key={col.status} className={`column col-${col.status}`} aria-label={`${col.label}: ${items.length}`}>
              <div className="column-head">
                <span className="dot" />
                {col.label}
                <span className="count">{items.length}</span>
              </div>
              <ol className="cards">
                {items.map((task) => (
                  <TaskCard key={task.id} task={task} agent={agents.find((a) => a.id === task.assigneeId)} onSelectAgent={onSelectAgent} />
                ))}
                {items.length === 0 && <li className="empty-col">Nothing here</li>}
              </ol>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function TaskCard({ task, agent, onSelectAgent }: { task: Task; agent: Agent | undefined; onSelectAgent: (id: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const prNumber = task.prUrl ? /\/pull\/(\d+)/.exec(task.prUrl)?.[1] : null;

  return (
    <li className="card">
      <p className="card-title">{task.title}</p>
      {task.note && <p className="card-note">{task.note}</p>}
      <div className="card-meta">
        {agent ? (
          <button className="chip" onClick={() => onSelectAgent(agent.id)} title={`Open ${agent.name}'s activity`}>
            <span className="chip-dot" style={{ background: agentColor(agent.name) }} />
            {agent.name}
          </button>
        ) : (
          <span className="chip ghost">Unassigned</span>
        )}
        {task.branch && <code className="branch">{task.branch}</code>}
      </div>
      <div className="card-foot">
        <span className="muted small">{timeAgo(task.updatedAt)}</span>
        {task.prUrl && (
          <a className="link" href={task.prUrl} target="_blank" rel="noreferrer">
            PR #{prNumber ?? "?"} ↗
          </a>
        )}
        {task.status === "review" && !task.prUrl && (
          <button
            className="btn small"
            onClick={async () => setError(await api.markDone(task.id))}
            title="You've reviewed and merged the branch yourself"
          >
            Mark done
          </button>
        )}
      </div>
      {error && <p className="error small">{error}</p>}
    </li>
  );
}
