import { SKILLS, skillTitle } from "../../shared/skills.js";
import { useEffect, useRef, useState } from "react";
import { api } from "../data/client.js";
import { initials } from "../../shared/names.js";
import type { TeamState } from "../../shared/types.js";
import { agentColor, STATUS_LABEL } from "../office/colors.js";
import { clock, usd } from "../ui/time.js";

const KIND_LABEL = { text: "Said", tool: "Did", result: "Result", error: "Problem", system: "Turn" } as const;

/** One agent up close: status, spend, task, and a live log of everything it did. */
export function AgentDrawer({ state, agentId, onClose }: { state: TeamState; agentId: string; onClose: () => void }) {
  const agent = state.agents.find((a) => a.id === agentId);
  const closeRef = useRef<HTMLButtonElement>(null);
  const logRef = useRef<HTMLOListElement>(null);
  const entries = state.log.filter((e) => e.agentId === agentId);
  const [nudgeNote, setNudgeNote] = useState<string | null>(null);

  useEffect(() => closeRef.current?.focus(), [agentId]);
  useEffect(() => {
    const list = logRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [entries.length]);

  if (!agent) return null;
  const task = agent.taskId ? state.tasks.find((t) => t.id === agent.taskId) : undefined;

  return (
    <aside className="drawer" role="dialog" aria-modal="false" aria-labelledby="drawer-title">
      <header className="drawer-head">
        <span className="big-avatar" style={{ background: agentColor(agent.name) }} aria-hidden="true">
          {initials(agent.name)}
        </span>
        <div>
          <h2 id="drawer-title">{agent.name}</h2>
          <p className="muted small">
            {agent.role === "lead"
              ? "Lead · plans and assigns"
              : `${skillTitle(agent.skill)} specialist · ${agent.skill ? SKILLS[agent.skill].focus : "builds on their own branch"}`}
          </p>
        </div>
        <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close (Esc)">
          ✕
        </button>
      </header>

      <dl className="stats">
        <div>
          <dt>Status</dt>
          <dd>
            <span className={`status-dot s-${agent.status}`} /> {STATUS_LABEL[agent.status]}
          </dd>
        </div>
        <div>
          <dt>Spent</dt>
          <dd>{usd(agent.costUsd)}</dd>
        </div>
        <div>
          <dt>Turns</dt>
          <dd>{agent.turns}</dd>
        </div>
      </dl>

      {agent.role === "worker" && (
        <div className="drawer-task">
          <p className="muted small">Current task</p>
          <p className="strong">{task?.title ?? "None. Free for the next one."}</p>
          {task?.branch && <code className="branch">{task.branch}</code>}
        </div>
      )}

      {(agent.status === "error" || (agent.status === "idle" && agent.taskId)) && (
        <div className="nudge">
          <p className="small muted">
            {agent.status === "error" ? `${agent.name}'s last turn failed (see below).` : `${agent.name} has a task but isn't working on it.`}
          </p>
          <button
            className="btn small"
            onClick={async () => setNudgeNote((await api.nudge(agent.id)) ?? `Sent. ${agent.name} will pick it back up.`)}
          >
            Nudge {agent.name}
          </button>
          {nudgeNote && <p className="small muted">{nudgeNote}</p>}
        </div>
      )}

      <h3 className="log-title">Activity</h3>
      <ol className="log" ref={logRef}>
        {entries.length === 0 && <li className="muted small">Nothing yet. Activity shows up here as {agent.name} works.</li>}
        {entries.map((e) => (
          <li key={e.id} className={`log-entry k-${e.kind}`}>
            <time>{clock(e.at)}</time>
            <span className="log-kind">{KIND_LABEL[e.kind]}</span>
            <span className="log-text">{e.text}</span>
          </li>
        ))}
      </ol>
    </aside>
  );
}
