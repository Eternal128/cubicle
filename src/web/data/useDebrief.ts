// When the debrief opens, and since when it counts. The browser remembers the
// last time you looked at the office (per repo); coming back after a while
// opens the debrief by itself if anything happened. "w" opens it any time,
// counting from when you last closed it.
import { useEffect, useRef, useState } from "react";
import type { TeamState } from "../../shared/types.js";
import { debrief, visitOf, worthShowing, type Debrief, type Visit } from "./debrief.js";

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

export interface DebriefControl {
  /** The debrief on screen, worked out live, or null. */
  current: Debrief | null;
  /** Opened because you came back (not because you asked). */
  automatic: boolean;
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
  useEffect(() => {
    if (!state || from) return;
    const now = Date.now();
    const last = remember ? load(state.repoName) : null;
    if (last && worthShowing(debrief(state, last, now))) setFrom({ visit: last, open: true, automatic: true });
    // Not worth opening now, but "w" still counts from when you last looked.
    else setFrom({ visit: last ?? visitOf(state, now), open: false, automatic: false });
  }, [state, from, remember]);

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
      const now = Date.now();
      if (document.visibilityState === "hidden") {
        hidden = visitOf(s, now);
        if (!s.demo && !unread.current) save(s.repoName, hidden);
      } else if (hidden) {
        const away = hidden;
        hidden = null;
        if (worthShowing(debrief(s, away, now))) setFrom((f) => (f?.open ? f : { visit: away, open: true, automatic: true }));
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
    current: state && from?.open ? debrief(state, from.visit, Date.now()) : null,
    automatic: from?.automatic ?? false,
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
