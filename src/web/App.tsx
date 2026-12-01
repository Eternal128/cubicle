import { useEffect, useRef, useState } from "react";
import { HOSTED_DEMO } from "./data/client.js";
import { openQuestions } from "./data/reducer.js";
import { useTeam } from "./data/useTeam.js";
import { TaskBoard } from "./board/TaskBoard.js";
import { Office } from "./office/Office.js";
import { ActionItems } from "./panels/ActionItems.js";
import { AgentDrawer } from "./panels/AgentDrawer.js";
import { ChatPanel } from "./panels/ChatPanel.js";
import { useMuted, useSounds } from "./sound/useSounds.js";
import { useTheme } from "./ui/theme.js";
import { Logo, TopBar } from "./ui/TopBar.js";

export function App() {
  const { state, connection } = useTeam();
  useSounds(state);
  const [selected, setSelected] = useState<string | null>(null);
  const chatInput = useRef<HTMLTextAreaElement>(null);
  const [, toggleTheme] = useTheme();
  const [, toggleSound] = useMuted();

  // Shortcuts: "/" focuses the chat, "t" switches theme, Esc closes the drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === "Escape") setSelected(null);
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        chatInput.current?.focus();
      } else if (e.key === "t") toggleTheme();
      else if (e.key === "m") toggleSound();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleTheme, toggleSound]);

  if (!state) {
    return (
      <div className="loading">
        <Logo />
        <p>{connection === "offline" ? "Can't reach Cubicle. Is it running?" : "Opening the office…"}</p>
      </div>
    );
  }

  const select = (id: string) => setSelected((current) => (current === id ? null : id));

  return (
    <div className={`app${selected ? " with-drawer" : ""}`}>
      <TopBar state={state} connection={connection} />
      {HOSTED_DEMO && <DemoBanner />}
      <main className="layout">
        <section className="office-wrap" aria-label="Office">
          <Office state={state} selectedId={selected} onSelect={select} />
          <Legend />
        </section>
        <div className="side">
          <ActionItems items={openQuestions(state)} agents={state.agents} />
          <ChatPanel state={state} inputRef={chatInput} />
        </div>
        <TaskBoard tasks={state.tasks} agents={state.agents} onSelectAgent={select} />
      </main>
      {selected && <AgentDrawer state={state} agentId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

/** Only in the hosted demo: says what this is and how to get the real thing. */
function DemoBanner() {
  return (
    <aside className="demo-banner" aria-label="About this demo">
      <p>
        <strong>Live demo.</strong> A simulated team runs right here in your browser: same office, same engine, no AI calls and nothing
        sent anywhere. Click the suggested request to start.
      </p>
      <a className="btn primary small" href="https://github.com/Eternal128/cubicle#use-it-on-your-own-repo" target="_blank" rel="noreferrer">
        Run real agents on your repo ↗
      </a>
    </aside>
  );
}

function Legend() {
  const items = [
    ["working", "Working"],
    ["thinking", "Thinking"],
    ["waiting", "Waiting for you"],
    ["idle", "Free"],
    ["error", "Stuck"],
  ] as const;
  return (
    <ul className="legend" aria-label="Status colours">
      {items.map(([status, label]) => (
        <li key={status}>
          <span className={`status-dot s-${status}`} />
          {label}
        </li>
      ))}
      <li className="legend-hint">Click a desk to see what that agent is doing</li>
    </ul>
  );
}
