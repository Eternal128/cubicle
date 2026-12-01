// Connects the team's state to the sound effects: a short sound for each
// change that matters to you (see cues.ts). Typing and walking are silent.
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { TeamState } from "../../shared/types.js";
import { cuesBetween } from "./cues.js";
import { isMuted, onMutedChange, play, setMuted, unlockOnGesture } from "./sfx.js";

export function useSounds(state: TeamState | null) {
  const prev = useRef<TeamState | null>(null);

  useEffect(() => unlockOnGesture(), []);

  useEffect(() => {
    if (!state) return;
    for (const cue of cuesBetween(prev.current, state)) play(cue);
    prev.current = state;
  }, [state]);
}

export function useMuted(): [boolean, () => void] {
  const muted = useSyncExternalStore(onMutedChange, isMuted, () => false);
  return [muted, () => setMuted(!isMuted())];
}
