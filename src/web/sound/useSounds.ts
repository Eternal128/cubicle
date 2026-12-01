// Connects the team's state to the sound effects: a jingle for each notable
// change, keyboard clicks while anyone types, footsteps while anyone walks.
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { TeamState } from "../../shared/types.js";
import { anyoneTyping, cuesBetween } from "./cues.js";
import { footstep, isMuted, keyClick, onMutedChange, play, setMuted, unlockOnGesture } from "./sfx.js";

/** People currently walking, reported by the office's animation loop. */
let walkers = 0;
export function setWalkers(count: number) {
  walkers = count;
}

export function useSounds(state: TeamState | null) {
  const prev = useRef<TeamState | null>(null);
  const typing = useRef(false);

  useEffect(() => unlockOnGesture(), []);

  useEffect(() => {
    if (!state) return;
    for (const cue of cuesBetween(prev.current, state)) play(cue);
    prev.current = state;
    typing.current = anyoneTyping(state);
  }, [state]);

  // Ambient: irregular key clicks while anyone types, steps while anyone walks.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let step = 0;
    const tick = () => {
      if (typing.current && Math.random() < 0.55) keyClick();
      if (walkers > 0 && step++ % 2 === 0) footstep();
      timer = setTimeout(tick, 110 + Math.random() * 90);
    };
    timer = setTimeout(tick, 200);
    return () => clearTimeout(timer);
  }, []);
}

export function useMuted(): [boolean, () => void] {
  const muted = useSyncExternalStore(onMutedChange, isMuted, () => false);
  return [muted, () => setMuted(!isMuted())];
}
