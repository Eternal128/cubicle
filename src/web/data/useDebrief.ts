// When the debrief opens, and since when it counts. The browser remembers the
// last time you looked at the office (per repo); coming back after a while
// opens the debrief by itself if anything happened. "w" opens it any time,
// counting from when you last closed it. The summary itself (debrief.ts) is
// only fetched after a real absence, so a normal visit never loads it.
import { useEffect, useRef, useState } from "react";
import type { TeamState } from "../../shared/types.js";
import { AWAY_MS, type Visit, visitOf } from "./visit.js";

/** How often a visible office notes that you're still looking. */
const SAVE_EVERY_MS = 30_000;
const key = (repo: string) => `cubicle:visit:${repo}`;

function load(repo: string): Visit | null {
  try {
    const raw = localStorage.getItem(key(repo));
    const visit = raw ? (JSON.parse(raw) as Partial<Visit>) : null;
    if (!visit || typeof visit.at !== "number") return null;
    return {
      at: visit.at,
      cost: visit.cost ?? {},
      turns: visit.turns ?? {},
      ...(Array.isArray(visit.ready) ? { ready: visit.ready } : {}),
      ...(Array.isArray(visit.done) ? { done: visit.done } : {}),
    };
  } catch {
    return null;
  }
}

function save(repo: string, visit: Visit) {
  try {
    localStorage.setItem(key(repo), JSON.stringify(visit));
  } catch {
    // Private mode: no debrief next time, nothing else lost.
  }
}

/** Is there news since `visit`, after an absence long enough to open the debrief by itself? */
async function newsSince(state: TeamState, visit: Visit): Promise<boolean> {
  const now = Date.now();
  if (now - visit.at < AWAY_MS) return false; // checked first, so a short visit never fetches the summary
  const { debrief, worthShowing } = await import("./debrief.js");
  return worthShowing(debrief(state, visit, now));
}

export interface DebriefControl {
  /** The debrief on screen: since when it counts, and whether it opened because you came back (not because you asked). Null when closed. */
  open: { visit: Visit; automatic: boolean } | null;
  show(): void;
  close(): void;
}

export function useDebrief(state: TeamState | null): DebriefControl {
  // Counted from here when it's open; the start of "since you last caught up" otherwise.
  const [from, setFrom] = useState<{ visit: Visit; open: boolean; automatic: boolean } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  // The hosted demo starts fresh on every load: nothing to remember.
  const remember = state !== null && !state.demo;

  // First sight of the office: compare with the last time you looked.
  const started = useRef(false);
  useEffect(() => {
    if (!state || started.current) return;
    started.current = true;
    const last = remember ? load(state.repoName) : null;
    // Until we know, "w" counts from when you last looked.
    setFrom({ visit: last ?? visitOf(state, Date.now()), open: false, automatic: false });
    if (!last) return;
    void newsSince(state, last).then((news) => {
      if (news) setFrom((f) => (f?.open ? f : { visit: last, open: true, automatic: true }));
    });
  }, [state, remember]);

  // While you're looking, keep the "last looked" note fresh.
  const savedAt = useRef(0);
  // While a debrief that opened by itself is unread, the last visit stays as it was:
  // a reload or crash brings the same debrief back.
  const unread = useRef(false);
  unread.current = !!from?.open && from.automatic;
  useEffect(() => {
    if (!state || !from || !remember || unread.current || document.visibilityState !== "visible") return;
    const now = Date.now();
    if (now - savedAt.current < SAVE_EVERY_MS) return;
    savedAt.current = now;
    save(state.repoName, visitOf(state, now));
  }, [state, from, remember]);

  // Leaving (another tab, a closed laptop) and coming back.
  useEffect(() => {
    let hidden: Visit | null = null;
    const onChange = () => {
      const s = stateRef.current;
      if (!s) return;
      if (document.visibilityState === "hidden") {
        hidden = visitOf(s, Date.now());
        if (!s.demo && !unread.current) save(s.repoName, hidden);
      } else if (hidden) {
        const away = hidden;
        hidden = null;
        void newsSince(s, away).then((news) => {
          if (news) setFrom((f) => (f?.open ? f : { visit: away, open: true, automatic: true }));
        });
      }
    };
    document.addEventListener("visibilitychange", onChange);
    window.addEventListener("pagehide", onChange);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("pagehide", onChange);
    };
  }, []);

  return {
    open: from?.open ? { visit: from.visit, automatic: from.automatic } : null,
    show: () => setFrom((f) => (f ? { ...f, open: true, automatic: false } : f)),
    close: () => {
      const s = stateRef.current;
      if (!s) return;
      const now = visitOf(s, Date.now());
      if (!s.demo) save(s.repoName, now);
      setFrom({ visit: now, open: false, automatic: false });
    },
  };
}
