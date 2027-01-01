// The app's frame: a top bar, the office, and a side panel beside it (never
// on top of it). Only the caption line, the zoom buttons and short-lived notes
// sit over the office, so the whole floor stays visible while the team works.
// On a phone the office goes on top and the panel below it.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { TeamState } from "../shared/types.js";
import { HOSTED_DEMO } from "./data/client.js";
import { openQuestions, readyToMerge, unreadSince } from "./data/reducer.js";
import { useDebrief } from "./data/useDebrief.js";
import { useTeam } from "./data/useTeam.js";
import { BlogSkeleton } from "./blog/BlogSkeleton.js";
import { Caption } from "./office/Caption.js";
import { Office } from "./office/Office.js";
import {
  AgentDrawer,
  CostsPanel,
  DebriefCard,
  DebugPanel,
  DrawerSkeleton,
  MergeCase,
  ModalSkeleton,
  PanelSkeleton,
  preloadPanels,
  ReplayPlayer,
  SettingsModal,
  ShortcutHelp,
  Welcome,
} from "./panels/lazy.js";
import { useMuted, useSounds } from "./sound/useSounds.js";
import { ErrorBoundary } from "./ui/ErrorBoundary.js";
import { Rail, type RailTab } from "./ui/Rail.js";
import { REPO_URL, useRoute } from "./ui/site.js";
import { useTheme } from "./ui/theme.js";
import { Logo, TopBar } from "./ui/TopBar.js";
import { Icon } from "./ui/Icon.js";
import type { ReplayFrame } from "./panels/ReplayPlayer.js";

// The blog is its own chunk: the office never pays for the posts.
const Blog = lazy(() => import("./blog/Blog.js").then((m) => ({ default: m.Blog })));

const WELCOME_KEY = "cubicle:welcomed";
const welcomed = () => {
  try {
    return localStorage.getItem(WELCOME_KEY) === "yes";
  } catch {
    return true;
  }
};

export function App() {
  const { state: live, connection } = useTeam();
  useSounds(live);
  const catchUp = useDebrief(live);
  // Replay shows the team as it was; the top bar, the tab title and the panels that act stay live.
  const [replaying, setReplaying] = useState(false);
  const [frame, setFrame] = useState<ReplayFrame | null>(null);
  const replayingRef = useRef(replaying);
  replayingRef.current = replaying;
  const state = replaying && frame ? frame.state : live;
  const catchUpRef = useRef(catchUp);
  catchUpRef.current = catchUp;
  const [selected, setSelected] = useState<string | null>(null);
  // The task whose "Why merge?" panel is open.
  const [mergeTaskId, setMergeTaskId] = useState<string | null>(null);
  const [railOpen, setRailOpen] = useState(true);
  const [railTab, setRailTab] = useState<RailTab>("chat");
  const [debugOpen, setDebugOpen] = useState(false);
  const [costsOpen, setCostsOpen] = useState(false);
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
  const agentsRef = useRef<string[]>([]);
  agentsRef.current = state?.agents.map((a) => a.id) ?? [];
  const railRef = useRef({ open: railOpen, tab: railTab });
  railRef.current = { open: railOpen, tab: railTab };
  // Only the hosted demo has pages besides the office.
  const route = useRoute();
  const blogOpen = HOSTED_DEMO && route.page !== "office";
  const blogOpenRef = useRef(blogOpen);
  blogOpenRef.current = blogOpen;

  /** Show a tab; asking for the tab that's already showing goes back to the chat (or hides the panel, for the chat). */
  const toggleTab = (tab: RailTab) => {
    const { open, tab: current } = railRef.current;
    if (!open) {
      setRailOpen(true);
      setRailTab(tab);
    } else if (current !== tab) setRailTab(tab);
    else if (tab === "chat") setRailOpen(false);
    else setRailTab("chat");
  };

  // The tab title counts what's waiting for you, so you notice from another tab.
  const questionCount = live ? openQuestions(live).length : 0;
  const waiting = live ? questionCount + readyToMerge(live).length : 0;
  useEffect(() => {
    if (blogOpen) return; // the blog names its own pages
    const base = live ? `${live.officeName || "Cubicle"} · ${live.repoName}` : "Cubicle";
    document.title = waiting > 0 ? `(${waiting}) ${base}` : base;
  }, [waiting, live?.repoName, live?.officeName, blogOpen]);

  // A new question blocks work, so a hidden panel comes back to show it.
  const lastQuestions = useRef(questionCount);
  useEffect(() => {
    if (questionCount > lastQuestions.current && !replayingRef.current) setRailOpen(true);
    lastQuestions.current = questionCount;
  }, [questionCount]);

  // Once the office is on screen, fetch the on-demand panels in the background.
  const ready = live !== null;
  useEffect(() => {
    if (ready) preloadPanels();
  }, [ready]);
  const [problem, setProblem] = useState<string | null>(null);
  const [bannerOpen, setBannerOpen] = useState(true);
  const unread = useUnread(live, railOpen && railTab === "chat" && !replaying);
  const chatInput = useRef<HTMLTextAreaElement>(null);
  const [, toggleTheme] = useTheme();
  const [, toggleSound] = useMuted();

  // Shortcuts: "/" focuses the chat, "c" shows or hides the chat, "b" the task
  // board, "a" the activity feed, 1-9 open an agent, "t" theme, "m" mute,
  // "w" what happened while you were away, "$" what it cost, "r" replay (Space
  // plays or pauses), "d" the debug view, "?" the list. Esc closes whatever is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A key a panel already used (a number picking a question's choice) isn't also a shortcut.
      if (e.defaultPrevented) return;
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === "Escape") {
        setSelected(null);
        setDebugOpen(false);
        setCostsOpen(false);
        setHelpOpen(false);
        setSettingsOpen(false);
        if (catchUpRef.current.open) catchUpRef.current.close();
        setReplaying(false);
        if (railRef.current.tab !== "chat") setRailTab("chat");
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      // Reading the blog, only theme and sound make sense: the rest act on the hidden office.
      if (blogOpenRef.current && e.key !== "t" && e.key !== "m") return;
      if (e.key === "/") {
        e.preventDefault();
        setRailOpen(true);
        setRailTab("chat");
        requestAnimationFrame(() => chatInput.current?.focus());
      } else if (e.key === "c") toggleTab("chat");
      else if (e.key === "b") toggleTab("board");
      else if (e.key === "a") toggleTab("activity");
      else if (e.key === "w") catchUpRef.current.show();
      else if (e.key === "r") {
        setSelected(null);
        setReplaying((on) => !on);
      }
      else if (e.key === "$") {
        setDebugOpen(false);
        setCostsOpen((open) => !open);
      } else if (e.key === "d") {
        setCostsOpen(false);
        setDebugOpen((open) => !open);
      } else if (e.key === "?") setHelpOpen((open) => !open);
      else if (e.key === ",") setSettingsOpen(true);
      else if (/^[1-9]$/.test(e.key) && !replayingRef.current) {
        const id = agentsRef.current[Number(e.key) - 1];
        if (id) setSelected((current) => (current === id ? null : id));
      } else if (e.key === "t") toggleTheme();
      else if (e.key === "m") toggleSound();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleTheme, toggleSound]);

  // Once the "Why merge?" panel is gone (its task left the board, or the blog opened), it stays
  // gone: it never reopens by itself.
  const mergeTaskGone = mergeTaskId !== null && (blogOpen || (state !== null && !state.tasks.some((t) => t.id === mergeTaskId)));
  useEffect(() => {
    if (mergeTaskGone) setMergeTaskId(null);
  }, [mergeTaskGone]);

  if (!state || !live) {
    return (
      <div className="loading">
        <Logo />
        <p>{connection !== "offline" ? "Opening the office…" : HOSTED_DEMO ? "The demo didn't load. Check your connection, then reload the page." : "Can't reach Cubicle. Is it running?"}</p>
      </div>
    );
  }

  // An agent's desk acts on the live team, so it doesn't open from a replay.
  const select = (id: string) => {
    if (!replaying) setSelected((current) => (current === id ? null : id));
  };
  const clock = replaying && frame ? frame.clock : undefined;
  const mergeTask = state.tasks.find((t) => t.id === mergeTaskId);

  return (
    <div className={`app${railOpen ? " rail-open" : ""}`}>
      <TopBar
        state={live}
        connection={connection}
        panelHidden={!railOpen}
        panelBadge={questionCount + unread}
        onShowPanel={() => setRailOpen(true)}
        onOpenBoard={() => {
          setRailOpen(true);
          setRailTab("board");
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenCosts={() => {
          setDebugOpen(false);
          setCostsOpen((open) => !open);
        }}
        onOpenHelp={() => setHelpOpen(true)}
        onCatchUp={catchUp.show}
        onReplay={() => {
          setSelected(null);
          setReplaying((on) => !on);
        }}
        onProblem={setProblem}
        replaying={replaying}
        site={HOSTED_DEMO ? { route } : undefined}
      />
      {blogOpen && (
        <Suspense fallback={<BlogSkeleton />}>
          <ErrorBoundary as="panel">
            <Blog route={route} />
          </ErrorBoundary>
        </Suspense>
      )}
      {HOSTED_DEMO && bannerOpen && !blogOpen && !replaying && <DemoStrip onClose={() => setBannerOpen(false)} />}
      {replaying && !blogOpen && (
        <Suspense fallback={<div className="replay-bar" aria-busy="true" />}>
          <ReplayPlayer live={live} waiting={waiting} onFrame={setFrame} onClose={() => setReplaying(false)} />
        </Suspense>
      )}
      {/* Hidden, not unmounted, while the blog is open: the team keeps working and the office keeps its place. */}
      <div className="body" hidden={blogOpen}>
        <main className="stage">
          <section className="office-wrap" aria-label="Office">
            <Office state={state} selectedId={selected} onSelect={select} clock={clock} />
          </section>
          {problem && (
            <div className="overlay toast" role="alert">
              <span className="error">{problem}</span>
              <button className="icon-btn" onClick={() => setProblem(null)} aria-label="Dismiss">
                <Icon name="x" />
              </button>
            </div>
          )}
          {!replaying && !problem && <ResumedToast resumed={state.resumed ?? null} />}
          <Caption state={state} onSelect={select} clock={clock} />
          {costsOpen && (
            <div className="overlay board-sheet">
              <Suspense fallback={<PanelSkeleton rows={6} />}>
                <CostsPanel state={live} onClose={() => setCostsOpen(false)} />
              </Suspense>
            </div>
          )}
          {debugOpen && (
            <div className="overlay board-sheet">
              <Suspense fallback={<PanelSkeleton rows={6} />}>
                <DebugPanel state={live} onClose={() => setDebugOpen(false)} />
              </Suspense>
            </div>
          )}
        </main>
        {railOpen && (
          <Rail
            state={state}
            tab={railTab}
            onTab={setRailTab}
            onHide={() => setRailOpen(false)}
            unread={unread}
            chatInput={chatInput}
            onSelectAgent={select}
            onWhyMerge={setMergeTaskId}
            readOnly={replaying}
          />
        )}
      </div>
      {mergeTask && !blogOpen && (
        <Suspense fallback={<ModalSkeleton className="merge-case" />}>
          <MergeCase task={mergeTask} actionItems={state.actionItems} onClose={() => setMergeTaskId(null)} />
        </Suspense>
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
      {catchUp.open && !welcomeOpen && !blogOpen && (
        <Suspense fallback={<ModalSkeleton className="debrief" />}>
          <DebriefCard
            state={live}
            visit={catchUp.open.visit}
            automatic={catchUp.open.automatic}
            onClose={catchUp.close}
            onOpenBoard={() => {
              catchUp.close();
              setRailOpen(true);
              setRailTab("board");
            }}
          />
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
      {selected && !blogOpen && !replaying && (
        <Suspense fallback={<DrawerSkeleton />}>
          {/* Keyed: another agent is another drawer. Sharing one would carry your message and console over to them. */}
          <AgentDrawer key={selected} state={state} agentId={selected} onClose={() => setSelected(null)} />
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
      <span className="toast-icon">
        <Icon name="arrow-clockwise" />
      </span>
      <span>
        <strong>{names}</strong> kept working while Cubicle was closed. Picked back up.
      </span>
      <button className="icon-btn" onClick={() => setHidden(resumed.at)} aria-label="Dismiss">
        <Icon name="x" />
      </button>
    </div>
  );
}

/** Messages to you that arrived while the chat wasn't showing. */
function useUnread(state: TeamState | null, showing: boolean): number {
  const seen = useRef<string | null>(null);
  const newest = state?.messages.at(-1)?.id ?? null;
  useEffect(() => {
    if (showing) seen.current = newest;
  }, [showing, newest]);
  return showing || !state ? 0 : unreadSince(state.messages, seen.current);
}

/** Only in the hosted demo: what this is and how to get the real thing. A strip under the top bar, never over the office. */
function DemoStrip({ onClose }: { onClose: () => void }) {
  return (
    <aside className="demo-strip" aria-label="About this demo">
      <p>
        <strong>Live demo.</strong> A simulated team runs right here in your browser: no AI calls, nothing sent anywhere.
      </p>
      <a href={`${REPO_URL}#use-it-on-your-own-repo`} target="_blank" rel="noreferrer">
        Run real agents on your repo <Icon name="arrow-up-right" />
      </a>
      <button className="icon-btn" onClick={onClose} aria-label="Hide this note">
        <Icon name="x" />
      </button>
    </aside>
  );
}
