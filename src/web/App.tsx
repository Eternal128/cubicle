import { Caption } from "./office/Caption.js";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { TeamState } from "../shared/types.js";
import { HOSTED_DEMO } from "./data/client.js";
import { openQuestions, readyToMerge } from "./data/reducer.js";
import { useTeam } from "./data/useTeam.js";
import { BlogSkeleton } from "./blog/BlogSkeleton.js";
import { Office } from "./office/Office.js";
import { ActionItems } from "./panels/ActionItems.js";
import {
  ActivityFeed,
  AgentDrawer,
  DebugPanel,
  DrawerSkeleton,
  ModalSkeleton,
  PanelSkeleton,
  preloadPanels,
  SettingsModal,
  ShortcutHelp,
  TaskBoard,
  Welcome,
} from "./panels/lazy.js";

const WELCOME_KEY = "cubicle:welcomed";
const welcomed = () => {
  try {
    return localStorage.getItem(WELCOME_KEY) === "yes";
  } catch {
    return true;
  }
};
import { ChatPanel } from "./panels/ChatPanel.js";
import { useMuted, useSounds } from "./sound/useSounds.js";
import { useTheme } from "./ui/theme.js";
import { REPO_URL, useRoute } from "./ui/site.js";
import { Logo, TopBar } from "./ui/TopBar.js";

// The blog is its own chunk: the office never pays for the posts.
const Blog = lazy(() => import("./blog/Blog.js").then((m) => ({ default: m.Blog })));

export function App() {
  const { state, connection } = useTeam();
  useSounds(state);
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
  // Only the hosted demo has pages besides the office.
  const route = useRoute();
  const blogOpen = HOSTED_DEMO && route.page !== "office";
  const blogOpenRef = useRef(blogOpen);
  blogOpenRef.current = blogOpen;
  const agentsRef = useRef<string[]>([]);
  agentsRef.current = state?.agents.map((a) => a.id) ?? [];

  // The tab title counts what's waiting for you, so you notice from another tab.
  const waiting = state ? openQuestions(state).length + readyToMerge(state).length : 0;
  useEffect(() => {
    if (blogOpen) return; // the blog names its own pages
    const base = state ? `${state.officeName || "Cubicle"} · ${state.repoName}` : "Cubicle";
    document.title = waiting > 0 ? `(${waiting}) ${base}` : base;
  }, [waiting, state?.repoName, state?.officeName, blogOpen]);
  // Once the office is on screen, fetch the on-demand panels in the background.
  const ready = state !== null;
  useEffect(() => {
    if (ready) preloadPanels();
  }, [ready]);
  const [bannerOpen, setBannerOpen] = useState(true);
  const unread = useUnread(state, chatOpen);
  const chatInput = useRef<HTMLTextAreaElement>(null);
  const [, toggleTheme] = useTheme();
  const [, toggleSound] = useMuted();

  // Shortcuts: "/" opens and focuses the chat, "c" shows or hides it, "b" the
  // task board, "a" the activity feed, 1-9 open an agent, "t" theme, "m" mute,
  // "d" the debug view, "?" the list. Esc closes whatever is open.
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
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      // Reading the blog, only theme and sound make sense: the rest act on the hidden office.
      if (blogOpenRef.current && e.key !== "t" && e.key !== "m") return;
      if (e.key === "/") {
        e.preventDefault();
        setChatOpen(true);
        requestAnimationFrame(() => chatInput.current?.focus());
      } else if (e.key === "c") setChatOpen((open) => !open);
      else if (e.key === "b") toggleSheet("board");
      else if (e.key === "a") toggleSheet("activity");
      else if (e.key === "d") toggleSheet("debug");
      else if (e.key === "?") setHelpOpen((open) => !open);
      else if (e.key === ",") setSettingsOpen(true);
      else if (/^[1-9]$/.test(e.key)) {
        const id = agentsRef.current[Number(e.key) - 1];
        if (id) setSelected((current) => (current === id ? null : id));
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
  const questions = openQuestions(state);
  const inReview = state.tasks.filter((t) => t.status === "review").length;

  // The office fills the screen; everything else floats over it.
  return (
    <div className="app">
      <TopBar
        state={state}
        connection={connection}
        onOpenBoard={() => setSheet("board")}
        onOpenSettings={() => setSettingsOpen(true)}
        site={HOSTED_DEMO ? { route } : undefined}
      />
      {blogOpen && (
        <Suspense fallback={<BlogSkeleton />}>
          <Blog route={route} />
        </Suspense>
      )}
      {/* Hidden, not unmounted, while the blog is open: the team keeps working and the office keeps its place. */}
      <main className={`stage${chatOpen ? " chat-open" : ""}`} hidden={blogOpen}>
        <section className="office-wrap" aria-label="Office">
          <Office state={state} selectedId={selected} onSelect={select} />
        </section>

        <ResumedToast resumed={state.resumed ?? null} />

        <div className="overlay overlay-side">
          <div className="overlay-top">
            {HOSTED_DEMO && bannerOpen && <DemoBanner onClose={() => setBannerOpen(false)} />}
            <ActionItems items={questions} agents={state.agents} tasks={state.tasks} />
          </div>

          <div className="overlay-bottom">
            <Caption state={state} onSelect={select} />

            <div className="overlay-dock">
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
            <ChatPanel state={state} inputRef={chatInput} onClose={() => setChatOpen(false)} />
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
            <Suspense fallback={<PanelSkeleton rows={5} />}>
              <TaskBoard tasks={state.tasks} agents={state.agents} onSelectAgent={select} onClose={() => setSheet(null)} />
            </Suspense>
          </div>
        )}
        {sheet === "activity" && (
          <div className="overlay board-sheet">
            <Suspense fallback={<PanelSkeleton rows={6} />}>
              <ActivityFeed state={state} onClose={() => setSheet(null)} />
            </Suspense>
          </div>
        )}
        {sheet === "debug" && (
          <div className="overlay board-sheet">
            <Suspense fallback={<PanelSkeleton rows={6} />}>
              <DebugPanel state={state} onClose={() => setSheet(null)} />
            </Suspense>
          </div>
        )}
        {helpOpen && (
          <Suspense fallback={<ModalSkeleton />}>
            <ShortcutHelp onClose={() => setHelpOpen(false)} />
          </Suspense>
        )}
        {settingsOpen && (
          <Suspense fallback={<ModalSkeleton className="settings" />}>
            <SettingsModal stack={state.stack} onClose={() => setSettingsOpen(false)} />
          </Suspense>
        )}
        {welcomeOpen && !state.demo && (
          <Suspense fallback={<ModalSkeleton className="welcome" />}>
            <Welcome
              onClose={closeWelcome}
              onOpenSettings={() => {
                closeWelcome();
                setSettingsOpen(true);
              }}
            />
          </Suspense>
        )}
      </main>
      {selected && !blogOpen && (
        <Suspense fallback={<DrawerSkeleton />}>
          <AgentDrawer state={state} agentId={selected} onClose={() => setSelected(null)} />
        </Suspense>
      )}
    </div>
  );
}

const TOAST_MS = 20_000;

/** After a restart: who kept working while Cubicle was closed. Shows for a while, or until closed. */
function ResumedToast({ resumed }: { resumed: TeamState["resumed"] }) {
  const [hidden, setHidden] = useState<number | null>(null);
  const [, expire] = useState(0);
  const at = resumed?.at ?? null;
  // One timer for when this toast runs out, rather than a clock for the page's whole life.
  useEffect(() => {
    if (at === null) return;
    const left = at + TOAST_MS - Date.now();
    if (left <= 0) return;
    const timer = setTimeout(() => expire((n) => n + 1), left);
    return () => clearTimeout(timer);
  }, [at]);
  if (!resumed || hidden === resumed.at || Date.now() - resumed.at > TOAST_MS) return null;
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
        href={`${REPO_URL}#use-it-on-your-own-repo`}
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
