import { AGENT_SKILLS, skillsFor } from "../../shared/agent-skills.js";
import { checker, isChecker } from "../../shared/checkers.js";
import { SKILLS, skillTitle } from "../../shared/skills.js";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { api } from "../data/client.js";
import { DeskConsole } from "./DeskConsole.js";
import { Delivery, deliveryHint } from "./ChatPanel.js";
import { initials } from "../../shared/names.js";
import type { TeamState } from "../../shared/types.js";
import { agentColor, STATUS_LABEL } from "../office/colors.js";
import { contextLeft } from "../ui/context.js";
import { useDraft } from "../ui/draft.js";
import { useFollow } from "../ui/follow.js";
import { clock, spend, tokenCount } from "../ui/time.js";

const KIND_LABEL = { text: "Said", tool: "Did", result: "Result", error: "Problem", system: "Turn" } as const;

/** One agent up close: status, spend, task, and a live log of everything it did. */
export function AgentDrawer({ state, agentId, onClose }: { state: TeamState; agentId: string; onClose: () => void }) {
  const agent = state.agents.find((a) => a.id === agentId);
  const closeRef = useRef<HTMLButtonElement>(null);
  const logRef = useRef<HTMLOListElement>(null);
  const entries = state.log.filter((e) => e.agentId === agentId);
  const [nudgeNote, setNudgeNote] = useState<string | null>(null);
  const [controlNote, setControlNote] = useState<string | null>(null);
  const { draft, setDraft, sent } = useDraft(`agent:${agentId}`);
  const [sendNote, setSendNote] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);

  useEffect(() => closeRef.current?.focus(), []);
  const onLogScroll = useFollow(logRef, entries.at(-1)?.id);

  if (!agent) return null;
  const task = agent.taskId ? state.tasks.find((t) => t.id === agent.taskId) : undefined;

  const context = contextLeft(agent.context);

  const control = async (action: "pause" | "resume" | "restart") => {
    const problem = await api.control(agent.id, action);
    setControlNote(
      problem ??
        (action === "pause"
          ? `${agent.name} is paused. Messages wait until you resume.`
          : action === "resume"
            ? `${agent.name} is back.`
            : `${agent.name} starts fresh: same task and branch, a clean memory.`),
    );
  };
  const sendDirect = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const before = Date.now() - 1000;
    const text = draft.trim();
    const problem = await api.send(text, agent.id);
    setSendNote(problem);
    if (!problem) {
      sent(text);
      setSentAt(before);
    }
  };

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
              : isChecker(agent.role)
                ? `${checker(agent.role).title} · ${checker(agent.role).does}`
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
            <span className={`status-dot s-${agent.paused ? "off" : agent.status}`} />{" "}
            {agent.paused ? "Paused" : STATUS_LABEL[agent.status]}
          </dd>
        </div>
        <div>
          <dt>Spent</dt>
          <dd title={agent.costUnknown ? "Codex reports tokens, not a price, so this cost is unknown" : undefined}>
            {spend(agent.costUsd, agent.costUnknown === true)}
          </dd>
        </div>
        {agent.tokens && (
          <div>
            <dt>Tokens</dt>
            <dd title={`${agent.tokens.input.toLocaleString()} in (${agent.tokens.cachedInput.toLocaleString()} cached), ${agent.tokens.output.toLocaleString()} out`}>
              {tokenCount(agent.tokens.input)} in · {tokenCount(agent.tokens.output)} out
            </dd>
          </div>
        )}
        <div>
          <dt>Turns</dt>
          <dd>{agent.turns}</dd>
        </div>
        <div className="stat-context">
          <dt>Context left</dt>
          <dd title={context.detail}>
            {context.text}
            <span className="sr-only">: {context.detail}</span>
          </dd>
        </div>
      </dl>

      {/* Closed by default: a builder has 20 or more, and open they push the console off a short screen. */}
      <details className="drawer-skills">
        <summary className="log-title">Skills ({skillsFor(agent).length})</summary>
        <ul className="skill-list" role="list">
          {skillsFor(agent).map((skill) => (
            <li key={skill} title={`Used ${AGENT_SKILLS[skill].use}`}>
              {AGENT_SKILLS[skill].title}
              <span className="sr-only">: used {AGENT_SKILLS[skill].use}</span>
            </li>
          ))}
        </ul>
      </details>

      <div className="drawer-controls" role="group" aria-label={`Control ${agent.name}`}>
        {agent.paused ? (
          <button className="btn small primary" onClick={() => void control("resume")}>
            Resume
          </button>
        ) : (
          <button className="btn small" onClick={() => void control("pause")} title="Stop this agent's turn; its messages wait">
            Pause
          </button>
        )}
        <button className="btn small" onClick={() => void control("restart")} title="Stop and start again with a fresh Claude Code session">
          Restart
        </button>
        {controlNote && <p className="small muted">{controlNote}</p>}
      </div>

      {agent.role !== "lead" && (
        <div className="drawer-task">
          <p className="muted small">Current task</p>
          <p className="strong">{task?.title ?? "None. Free for the next one."}</p>
          {task?.branch && <code className="branch">{task.branch}</code>}
        </div>
      )}

      {(agent.status === "error" || (agent.status === "idle" && agent.taskId)) && (
        <div className="nudge">
          <p className="small muted">
            {agent.status === "error"
              ? `${agent.name}'s last turn failed (see below).`
              : `${agent.name} has a task but isn't working on it.`}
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

      <form className="drawer-send" onSubmit={sendDirect}>
        <label className="sr-only" htmlFor="direct-message">
          Message {agent.name}
        </label>
        <input
          id="direct-message"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Message ${agent.name}…`}
          maxLength={4000}
          autoComplete="off"
        />
        <button className="btn small primary" disabled={!draft.trim()}>
          Send
        </button>
      </form>
      {sendNote && <p className="error small">{sendNote}</p>}
      {(() => {
        const last = sentAt
          ? [...state.messages].reverse().find((m) => m.from === "human" && m.to === agent.id && m.at >= sentAt)
          : undefined;
        return last ? (
          <Delivery message={last} name={agent.name} />
        ) : (
          <p className="small muted drawer-hint">{deliveryHint(agent, state.running)}</p>
        );
      })()}

      <h3 className="log-title">Console</h3>
      <DeskConsole agent={agent} />

      <h3 className="log-title">Activity</h3>
      <ol className="log" ref={logRef} onScroll={onLogScroll}>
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
