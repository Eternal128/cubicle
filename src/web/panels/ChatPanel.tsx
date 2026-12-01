import { type FormEvent, type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { Agent, Message, TeamState } from "../../shared/types.js";
import { api } from "../data/client.js";
import { agentColor } from "../office/colors.js";
import { clock } from "../ui/time.js";

const DEMO_PROMPTS = [
  "Polish the store before launch: dark mode, a shipping estimate at checkout, and tests for the cart total.",
];
const REAL_PROMPTS = [
  "Add a CONTRIBUTING.md with setup, test and PR steps.",
  "Find and fix any broken links in the README.",
  "Add unit tests for the most important untested module.",
];

export function ChatPanel({
  state,
  inputRef,
  onClose,
}: {
  state: TeamState;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onClose?: () => void;
}) {
  const lead = state.agents.find((a) => a.role === "lead");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const byId = new Map(state.agents.map((a) => [a.id, a]));

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [state.messages.length]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    const problem = await api.send(trimmed);
    setSending(false);
    setError(problem);
    if (!problem) setDraft("");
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
        <span className="muted">You talk to {lead?.name ?? "the lead"}</span>
        {onClose && (
          <button className="icon-btn" onClick={onClose} aria-label="Hide the chat (c)">
            –
          </button>
        )}
      </header>

      <ol className="messages" ref={listRef} aria-live="polite">
        {state.messages.length === 0 ? (
          <li className="chat-empty">
            <p>
              Tell {lead?.name ?? "the lead"} what you want built. They'll split it into tasks, hand them out, and report back.
            </p>
            <div className="suggestions">
              {(state.demo ? DEMO_PROMPTS : REAL_PROMPTS).map((p) => (
                <button key={p} className="suggestion" onClick={() => void send(p)} disabled={sending}>
                  {p}
                </button>
              ))}
            </div>
          </li>
        ) : (
          state.messages.map((m) => <ChatMessage key={m.id} message={m} byId={byId} />)
        )}
      </ol>

      <form className="composer" onSubmit={onSubmit}>
        <label className="sr-only" htmlFor="chat-input">
          Message {lead?.name}
        </label>
        <textarea
          id="chat-input"
          ref={inputRef}
          rows={2}
          placeholder={`Message ${lead?.name ?? "the lead"}…`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          maxLength={4000}
        />
        <button className="btn primary" type="submit" disabled={!draft.trim() || sending}>
          Send
        </button>
      </form>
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
    </li>
  );
}
