// Chiptune sound effects, synthesized with the Web Audio API: no audio files.
// Square and triangle notes, one short jingle per thing that matters to you.
// Quiet by design, mutable, and silent until the visitor first interacts with
// the page (browsers require that anyway).
import type { Cue } from "./cues.js";

export const SOUND_KEY = "cubicle:sound";
const MASTER = 0.6;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = readMuted();
const listeners = new Set<(muted: boolean) => void>();

function readMuted(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(SOUND_KEY) === "off";
  } catch {
    return false;
  }
}

/** Creates (or wakes) the audio context. Only works after a user gesture. */
function audio(): AudioContext | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = MASTER;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Call once: unlocks audio on the visitor's first click or key press. */
export function unlockOnGesture() {
  const unlock = () => {
    audio();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean) {
  muted = value;
  try {
    localStorage.setItem(SOUND_KEY, value ? "off" : "on");
  } catch {
    // Private mode: the choice lasts for this page only.
  }
  for (const listener of listeners) listener(value);
  if (!value) sweep(220, 660, 0.16, "square", 0.035); // a blip, so you hear that sound is on
}

export function onMutedChange(listener: (muted: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function ready(): AudioContext | null {
  if (muted || !ctx || ctx.state !== "running") return null;
  return ctx;
}

function note(freq: number, start: number, duration: number, type: OscillatorType, volume: number) {
  const a = ready();
  if (!a || !master) return;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const t = a.currentTime + start;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

function sweep(from: number, to: number, duration: number, type: OscillatorType, volume: number) {
  const a = ready();
  if (!a || !master) return;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  const t = a.currentTime;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + duration);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;

/** Plays one cue. */
export function play(cue: Cue) {
  switch (cue) {
    case "message":
      note(E5, 0, 0.07, "square", 0.04);
      note(C6 * 0.84, 0.08, 0.1, "square", 0.04);
      break;
    case "question": // rising arpeggio: someone needs you
      [C5, E5, G5, C6].forEach((f, i) => note(f, i * 0.07, 0.1, "square", 0.045));
      break;
    case "pr": // a bright ding
      note(C6, 0, 0.45, "triangle", 0.07);
      note(C6 * 1.5, 0.01, 0.35, "triangle", 0.035);
      break;
    case "done": // a tiny fanfare
      [C5, E5, G5].forEach((f, i) => note(f, i * 0.09, 0.09, "square", 0.04));
      note(C6, 0.27, 0.32, "square", 0.045);
      break;
    case "error":
      sweep(330, 140, 0.25, "square", 0.04);
      break;
  }
}
