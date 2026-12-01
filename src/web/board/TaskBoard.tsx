import { useState } from "react";
import type { Agent, Task } from "../../shared/types.js";
import { TASK_COLUMNS } from "../../shared/types.js";
import { api } from "../data/client.js";
import { agentColor } from "../office/colors.js";
import { timeAgo } from "../ui/time.js";

export function TaskBoard({
  tasks,
  agents,
  onSelectAgent,
  onClose,
}: {
  tasks: Task[];
  agents: Agent[];
  onSelectAgent: (id: string) => void;
  onClose?: () => void;
}) {
  return (
    <section className="board" aria-labelledby="board-title">
      <header className="section-head">
        <h2 id="board-title">Task board</h2>
        <span className="board-actions">
          <span className="muted">One task, one branch, one pull request</span>
          {tasks.some((t) => t.status === "review" && t.prUrl) && <CheckPrsButton />}
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close the task board (Esc)">
              ×
            </button>
          )}
        </span>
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
                  <TaskCard
                    key={task.id}
                    task={task}
                    tasks={tasks}
                    agent={agents.find((a) => a.id === task.assigneeId)}
                    onSelectAgent={onSelectAgent}
                  />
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

/** Merged PRs are noticed every minute; this checks right away. */
function CheckPrsButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn small"
      disabled={busy}
      title="Ask GitHub now whether any pull request was merged or closed"
      onClick={async () => {
        setBusy(true);
        await api.syncPullRequests();
        setBusy(false);
      }}
    >
      {busy ? "Checking…" : "Check PRs"}
    </button>
  );
}

function TaskCard({
  task,
  tasks,
  agent,
  onSelectAgent,
}: {
  task: Task;
  tasks: Task[];
  agent: Agent | undefined;
  onSelectAgent: (id: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const prNumber = task.prUrl ? /\/pull\/(\d+)/.exec(task.prUrl)?.[1] : null;
  const waitsFor = (task.dependsOn ?? []).map((id) => tasks.find((t) => t.id === id)).filter((t) => t && t.status !== "done");

  return (
    <li className={`card${task.pr?.ready ? " card-ready" : ""}`}>
      <p className="card-title">{task.title}</p>
      {task.note && <p className="card-note">{task.note}</p>}
      {waitsFor.length > 0 && <p className="card-waits">Waits for {waitsFor.map((t) => `"${t!.title}"`).join(", ")}</p>}
      {task.status === "review" && task.pr && <PrBadges pr={task.pr} />}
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
            {prNumber ? `PR #${prNumber} ↗` : "Open PR ↗"}
          </a>
        )}
        {task.status === "review" && !prNumber && (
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

/** A PR's health at a glance: ready, or what's in the way. */
function PrBadges({ pr }: { pr: NonNullable<Task["pr"]> }) {
  if (pr.ready) return <p className="pr-badges"><span className="badge badge-ready">Ready to merge</span></p>;
  return (
    <p className="pr-badges">
      {pr.conflicts && <span className="badge badge-bad">Merge conflicts</span>}
      {pr.checks === "failing" && <span className="badge badge-bad" title={pr.failing.join(", ")}>CI failing</span>}
      {pr.checks === "pending" && <span className="badge">CI running</span>}
      {pr.review === "changes_requested" && <span className="badge badge-bad">Changes requested</span>}
      {pr.review === "pending" && <span className="badge">Awaiting review</span>}
    </p>
  );
}
