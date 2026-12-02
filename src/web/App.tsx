import { Caption } from "./office/Caption.js";
import { useEffect, useRef, useState } from "react";
import type { TeamState } from "../shared/types.js";
import { HOSTED_DEMO } from "./data/client.js";
import { openQuestions, readyToMerge } from "./data/reducer.js";
import { useReplay } from "./data/useReplay.js";
import { useTeam } from "./data/useTeam.js";
import { TaskBoard } from "./board/TaskBoard.js";
import { Office } from "./office/Office.js";
import { ActionItems } from "./panels/ActionItems.js";
import { ActivityFeed } from "./panels/ActivityFeed.js";
import { DebugPanel, ShortcutHelp } from "./panels/Extras.js";
import { SettingsModal, Welcome } from "./panels/SettingsModal.js";

const WELCOME_KEY = "cubicle:welcomed";
const welcomed = () => {
  try {
    return localStorage.getItem(WELCOME_KEY) === "yes";
  } catch {
    return true;
  }
};
import { AgentDrawer } from "./panels/AgentDrawer.js";
import { ChatPanel } from "./panels/ChatPanel.js";
import { ReplayBar } from "./panels/ReplayBar.js";
import { useMuted, useSounds } from "./sound/useSounds.js";
import { useTheme } from "./ui/theme.js";
import { Logo, TopBar } from "./ui/TopBar.js";

export function App() {
  const { state: live, connection } = useTeam();
  useSounds(live);
  // Replay shows the team as it was; everything else stays live.
  const replay = useReplay(live);
  const replayRef = useRef(replay);
  replayRef.current = replay;
  const state = replay.state ?? live;
  const [selected, setSelected] = useState<string | null>(null);
  // Open from the start on wide screens; on a phone the office comes first.
  const [chatOpen, setChatOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 760);
  const [sheet, setSheet] = useState<"board" | "activity" | "debug" | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(() => !HOSTED_DEMO && !welcomed());
  const closeWelcome = () => {
    setWelcomeOpen(false);
    try {
      localStorage.setItem(WELCOME_KEY, "yes");
    } catch {
      // Private mode: it shows again next visit.
    }
  };
  const boardOpen = sheet === "board";
  const toggleSheet = (name: "board" | "activity" | "debug") => setSheet((open) => (open === name ? null : name));
  const agentsRef = useRef<string[]>([]);
  agentsRef.current = state?.agents.map((a) => a.id) ?? [];

  // The tab title counts what's waiting for you, so you notice from another tab.
  const waiting = live ? openQuestions(live).length + readyToMerge(live).length : 0;
  useEffect(() => {
    const base = state ? `${state.officeName || "Cubicle"} · ${state.repoName}` : "Cubicle";
    document.title = waiting > 0 ? `(${waiting}) ${base}` : base;
  }, [waiting, state?.repoName, state?.officeName]);
  const [bannerOpen, setBannerOpen] = useState(true);
  const unread = useUnread(live, chatOpen);
  const chatInput = useRef<HTMLTextAreaElement>(null);
  const [, toggleTheme] = useTheme();
  const [, toggleSound] = useMuted();

  // Shortcuts: "/" opens and focuses the chat, "c" shows or hides it, "b" the
  // task board, "a" the activity feed, 1-9 open an agent, "t" theme, "m" mute,
  // "r" replay, "d" the debug view, "?" the list. Esc closes whatever is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A key a panel already used (a number picking a question's choice) isn't also a shortcut.
      if (e.defaultPrevented) return;
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === "Escape") {
        setSelected(null);
        setSheet(null);
        setHelpOpen(false);
        setSettingsOpen(false);
        if (replayRef.current.open) replayRef.current.stop();
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        setChatOpen(true);
        requestAnimationFrame(() => chatInput.current?.focus());
      } else if (e.key === "c") setChatOpen((open) => !open);
      else if (e.key === "b") toggleSheet("board");
      else if (e.key === "a") toggleSheet("activity");
      else if (e.key === "r") (replayRef.current.open ? replayRef.current.stop : replayRef.current.start)();
      else if (e.key === " " && replayRef.current.state) {
        e.preventDefault();
        replayRef.current.togglePlay();
      }
      else if (e.key === "d") toggleSheet("debug");
      else if (e.key === "?") setHelpOpen((open) => !open);
      else if (e.key === ",") setSettingsOpen(true);
      else if (/^[1-9]$/.test(e.key) && !replayRef.current.open) {
        const id = agentsRef.current[Number(e.key) - 1];
        if (id) setSelected((current) => (current === id ? null : id));
      } else if (e.key === "t") toggleTheme();
      else if (e.key === "m") toggleSound();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleTheme, toggleSound]);

  if (!state || !live) {
    return (
      <div className="loading">
        <Logo />
        <p>{connection === "offline" ? "Can't reach Cubicle. Is it running?" : "Opening the office…"}</p>
      </div>
    );
  }

  const replaying = replay.open;
  // An agent's desk acts on the live team, so it doesn't open from a replay.
  const select = (id: string) => (replaying ? undefined : setSelected((current) => (current === id ? null : id)));
  const questions = openQuestions(state);
  const inReview = state.tasks.filter((t) => t.status === "review").length;

  // The office fills the screen; everything else floats over it.
  return (
    <div className="app">
      <TopBar
        state={live}
        connection={connection}
        onOpenBoard={() => setSheet("board")}
        onOpenSettings={() => setSettingsOpen(true)}
        onReplay={replaying ? replay.stop : replay.start}
        replaying={replaying}
      />
      <main className={`stage${chatOpen ? " chat-open" : ""}${replaying ? " replaying" : ""}`}>
        <section className="office-wrap" aria-label="Office">
          <Office state={state} selectedId={replaying ? null : selected} onSelect={select} clock={replay.state ? replay.clock : undefined} />
        </section>

        {!replaying && <ResumedToast resumed={state.resumed ?? null} />}

        {replaying && <ReplayBar replay={replay} waiting={openQuestions(live).length + readyToMerge(live).length} />}
        <div className="overlay overlay-side">
          <div className="overlay-top">
            {HOSTED_DEMO && bannerOpen && !replaying && <DemoBanner onClose={() => setBannerOpen(false)} />}
            {!replaying && <ActionItems items={questions} agents={state.agents} tasks={state.tasks} />}
          </div>

          <div className="overlay-bottom">
            <Caption state={state} onSelect={select} clock={replay.state ? replay.clock : undefined} />

            <div className="overlay-dock" hidden={replaying}>
              <Legend />
              <button className="dock-btn" aria-expanded={boardOpen} aria-controls="board-sheet" onClick={() => toggleSheet("board")}>
                <span aria-hidden="true">▦</span> Task board
                <span className="dock-count">{state.tasks.length}</span>
                {inReview > 0 && <span className="dock-note">{inReview} ready for you</span>}
              </button>
              <button className="dock-btn" aria-expanded={sheet === "activity"} onClick={() => toggleSheet("activity")}>
                <span aria-hidden="true">≡</span> Activity
              </button>
              <button className="dock-btn dock-help" onClick={() => setHelpOpen(true)} aria-label="Keyboard shortcuts (?)">
                ?
              </button>
            </div>
          </div>
        </div>

        {chatOpen ? (
          <div className="overlay chat-pop" id="chat-pop">
            <ChatPanel state={state} inputRef={chatInput} onClose={() => setChatOpen(false)} readOnly={replaying} />
          </div>
        ) : (
          <button className="chat-fab" aria-controls="chat-pop" aria-expanded="false" onClick={() => setChatOpen(true)}>
            <span aria-hidden="true">💬</span> Team chat
            {unread > 0 && (
              <span className="pill" aria-label={`${unread} new`}>
                {unread}
              </span>
            )}
          </button>
        )}

        {boardOpen && (
          <div className="overlay board-sheet" id="board-sheet">
            <TaskBoard tasks={state.tasks} agents={state.agents} onSelectAgent={select} onClose={() => setSheet(null)} readOnly={replaying} />
          </div>
        )}
        {sheet === "activity" && (
          <div className="overlay board-sheet">
            <ActivityFeed state={state} onClose={() => setSheet(null)} />
          </div>
        )}
        {sheet === "debug" && (
          <div className="overlay board-sheet">
            <DebugPanel state={state} onClose={() => setSheet(null)} />
          </div>
        )}
        {helpOpen && <ShortcutHelp onClose={() => setHelpOpen(false)} />}
        {settingsOpen && <SettingsModal stack={state.stack} onClose={() => setSettingsOpen(false)} />}
        {welcomeOpen && !state.demo && (
          <Welcome
            onClose={closeWelcome}
            onOpenSettings={() => {
              closeWelcome();
              setSettingsOpen(true);
            }}
          />
        )}
      </main>
      {/* An agent's desk acts on the live team: not from a replay. */}
      {selected && !replaying && <AgentDrawer state={state} agentId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

/** After a restart: who kept working while Cubicle was closed. Shows for a while, or until closed. */
function ResumedToast({ resumed }: { resumed: TeamState["resumed"] }) {
  const [hidden, setHidden] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 2000);
    return () => clearInterval(timer);
  }, []);
  if (!resumed || hidden === resumed.at || Date.now() - resumed.at > 20_000) return null;
  const names = resumed.names.length <= 1 ? resumed.names[0] : `${resumed.names.slice(0, -1).join(", ")} and ${resumed.names.at(-1)}`;
  return (
    <div className="overlay toast" role="status">
      <span className="toast-icon" aria-hidden="true">
        ↻
      </span>
      <span>
        <strong>{names}</strong> kept working while Cubicle was closed. Picked back up.
      </span>
      <button className="icon-btn" onClick={() => setHidden(resumed.at)} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}

/** Messages to you that arrived while the chat was closed. */
function useUnread(state: TeamState | null, open: boolean): number {
  const seen = useRef(0);
  const toHuman = state?.messages.filter((m) => m.to === "human").length ?? 0;
  useEffect(() => {
    if (open) seen.current = toHuman;
  }, [open, toHuman]);
  return open ? 0 : Math.max(0, toHuman - seen.current);
}

/** Only in the hosted demo: says what this is and how to get the real thing. */
function DemoBanner({ onClose }: { onClose: () => void }) {
  return (
    <aside className="demo-banner" aria-label="About this demo">
      <button className="icon-btn banner-close" onClick={onClose} aria-label="Hide this note">
        ×
      </button>
      <p>
        <strong>Live demo.</strong> A simulated team runs right here in your browser: same office, same engine, no AI calls and nothing sent
        anywhere. Click the suggested request in the chat to start.
      </p>
      <a
        className="btn primary small"
        href="https://github.com/Eternal128/cubicle#use-it-on-your-own-repo"
        target="_blank"
        rel="noreferrer"
      >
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
      <li className="legend-hint">Click anyone to see what they're doing</li>
    </ul>
  );
}
