import { useEffect, useRef, useState } from "react";
import { openQuestions } from "./data/reducer.js";
import { useTeam } from "./data/useTeam.js";
import { TaskBoard } from "./board/TaskBoard.js";
import { Office } from "./office/Office.js";
import { ActionItems } from "./panels/ActionItems.js";
import { AgentDrawer } from "./panels/AgentDrawer.js";
import { ChatPanel } from "./panels/ChatPanel.js";
import { useTheme } from "./ui/theme.js";
import { Logo, TopBar } from "./ui/TopBar.js";

export function App() {
  const { state, connection } = useTeam();
  const [selected, setSelected] = useState<string | null>(null);
  const chatInput = useRef<HTMLTextAreaElement>(null);
  const [, toggleTheme] = useTheme();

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
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleTheme]);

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
