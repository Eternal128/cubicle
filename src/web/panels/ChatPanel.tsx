import { type FormEvent, type KeyboardEvent, type RefObject, Suspense, useRef, useState } from "react";
import type { MessageMode } from "../../shared/schemas.js";
import type { Agent, Message, TeamState } from "../../shared/types.js";
import { api } from "../data/client.js";
import { agentColor } from "../office/colors.js";
import { useDraft } from "../ui/draft.js";
import { useFollow } from "../ui/follow.js";
import { clock } from "../ui/time.js";
import { IssuePicker, PanelSkeleton } from "./lazy.js";

const DEMO_PROMPTS = ["Polish the store before launch: dark mode, a shipping estimate at checkout, and tests for the cart total."];
const REAL_PROMPTS = [
  "Add a CONTRIBUTING.md with setup, test and PR steps.",
  "Find and fix any broken links in the README.",
  "Add unit tests for the most important untested module.",
];

const MODES: { value: MessageMode; label: string; hint: string }[] = [
  { value: "ask", label: "Ask", hint: "Just answer me: nothing gets planned" },
  { value: "build", label: "Build", hint: "Go and get it built" },
];

/** The chosen mode and person outlive the panel: switching side-panel tabs unmounts it, and the choices stay until you change them. */
let keptMode: MessageMode = "build";
let keptTo: string | null = null;

export function ChatPanel({
  state,
  inputRef,
  onClose,
  readOnly = false,
}: {
  state: TeamState;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onClose?: () => void;
  /** Replay: the chat as it was, with nothing to send. */
  readOnly?: boolean;
}) {
  const lead = state.agents.find((a) => a.role === "lead");
  const [toId, setToIdState] = useState<string>(keptTo ?? lead?.id ?? "lead");
  const setToId = (id: string) => {
    keptTo = id;
    setToIdState(id);
  };
  const to = state.agents.find((a) => a.id === toId) ?? lead;
  const { draft, setDraft, sent } = useDraft("chat");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [mode, setModeState] = useState<MessageMode>(keptMode);
  const setMode = (next: MessageMode) => {
    keptMode = next;
    setModeState(next);
  };
  const [picking, setPicking] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const byId = new Map(state.agents.map((a) => [a.id, a]));

  const newest = state.messages.at(-1);
  const onScroll = useFollow(listRef, newest?.id, newest?.from === "human");

  async function send(text: string, as: MessageMode = mode) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    const problem = await api.send(trimmed, to && to.role !== "lead" ? to.id : undefined, as);
    setSending(false);
    setError(problem);
    if (!problem) sent(trimmed);
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(draft);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(draft);
    }
  };

  return (
    <section className="panel chat" aria-labelledby="chat-title">
      <header className="section-head">
        <h2 id="chat-title">Team chat</h2>
        <span className="muted">Talk to anyone on the team</span>
        {onClose && (
          <button className="icon-btn" onClick={onClose} aria-label="Hide the chat (c)">
            –
          </button>
        )}
      </header>

      <ol className="messages" ref={listRef} onScroll={onScroll} aria-live="polite">
        {state.messages.length === 0 ? (
          <li className="chat-empty">
            <p>Tell {lead?.name ?? "the lead"} what you want built. They'll split it into tasks, hand them out, and report back.</p>
            <div className="suggestions" hidden={readOnly}>
              {(state.demo ? DEMO_PROMPTS : REAL_PROMPTS).map((p) => (
                <button key={p} className="suggestion" onClick={() => void send(p, "build")} disabled={sending}>
                  {p}
                </button>
              ))}
            </div>
          </li>
        ) : (
          state.messages.map((m) => <ChatMessage key={m.id} message={m} byId={byId} />)
        )}
      </ol>

      {!readOnly && (
        <>
          {picking && (
            <Suspense fallback={<PanelSkeleton rows={3} />}>
              <IssuePicker leadName={lead?.name ?? "the lead"} onClose={() => setPicking(false)} />
            </Suspense>
          )}
          <div className="composer-to">
            <label htmlFor="chat-to">To</label>
            <select id="chat-to" value={to?.id ?? ""} onChange={(e) => setToId(e.target.value)}>
              {state.agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.role === "lead" ? " (lead)" : ""}
                </option>
              ))}
            </select>
            <button className="btn small chat-issues" onClick={() => setPicking((p) => !p)} aria-expanded={picking}>
              From an issue
            </button>
            {to && <span className="composer-hint">{deliveryHint(to, state.running)}</span>}
          </div>
          <form className="composer" onSubmit={onSubmit}>
            <label className="sr-only" htmlFor="chat-input">
              Message {to?.name}
            </label>
            <textarea
              id="chat-input"
              ref={inputRef}
              rows={2}
              placeholder={`Message ${to?.name ?? "the lead"}…`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              maxLength={4000}
            />
            <div className="composer-send">
              {/* Native radios: Tab reaches the pair, arrow keys switch, screen readers name the group. */}
              <fieldset className="composer-mode">
                <legend className="sr-only">Message mode</legend>
                {MODES.map((m) => (
                  <label key={m.value} title={m.hint}>
                    <input type="radio" name="chat-mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} />
                    <span>{m.label}</span>
                    <span className="sr-only">: {m.hint}</span>
                  </label>
                ))}
              </fieldset>
              <button className="btn primary" type="submit" disabled={!draft.trim() || sending}>
                Send
              </button>
            </div>
          </form>
        </>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  );
}

function ChatMessage({ message, byId }: { message: Message; byId: Map<string, Agent> }) {
  const from = message.from === "human" ? null : byId.get(message.from);
  const to = message.to === "human" ? null : byId.get(message.to);
  const mine = message.from === "human";
  const side = mine || to !== null ? "team" : "to-you";
  const isBackchannel = !mine && message.to !== "human";

  return (
    <li className={`msg ${mine ? "mine" : ""} ${isBackchannel ? "backchannel" : ""} ${side}`}>
      <div className="msg-head">
        {mine ? (
          <span className="who">You{to ? ` → ${to.name}` : ""}</span>
        ) : (
          <span className="who">
            <span className="chip-dot" style={{ background: agentColor(from?.name ?? "") }} />
            {from?.name ?? message.from}
            {isBackchannel && to ? ` → ${to.name}` : ""}
          </span>
        )}
        <time className="muted small">{clock(message.at)}</time>
      </div>
      <p className="msg-text">{message.text}</p>
      {mine && message.delivery && to && <Delivery message={message} name={to.name} />}
    </li>
  );
}

/** What happens to a message sent to this agent right now: shown under the "To" menu. */
export function deliveryHint(agent: Agent, running: boolean): string {
  if (agent.paused) return `${agent.name} is paused: it waits until you resume them.`;
  if (!running) return `Sending starts the team.`;
  if (agent.status === "working" || agent.status === "thinking") return `${agent.name} is busy: they'll see it after their current step.`;
  if (agent.status === "waiting") return `${agent.name} is waiting on you: this goes with your answer.`;
  return `${agent.name} is free: this starts their next turn.`;
}

const DELIVERY: Record<NonNullable<Message["delivery"]>, (name: string) => string> = {
  live: (name) => `Sent · ${name} sees it after their current step`,
  waiting: (name) => `Waiting · ${name} reads it next turn`,
  seen: (name) => `Seen by ${name}`,
};

/** Sent, Waiting or Seen, under a message to an agent. */
export function Delivery({ message, name }: { message: Message; name: string }) {
  if (!message.delivery) return null;
  return (
    <p className={`delivery d-${message.delivery}`} aria-live="polite">
      <span className="delivery-mark" aria-hidden="true">
        {message.delivery === "seen" ? "✓✓" : message.delivery === "live" ? "✓" : "…"}
      </span>
      {DELIVERY[message.delivery](name)}
    </p>
  );
}
