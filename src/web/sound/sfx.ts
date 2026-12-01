// Chiptune sound effects, synthesized with the Web Audio API: no audio files.
// Square and triangle notes for the jingles, short filtered noise for
// keyboard clicks and footsteps. Quiet by design, mutable, and silent until
// the visitor first interacts with the page (browsers require that anyway).
import type { Cue } from "./cues.js";

export const SOUND_KEY = "cubicle:sound";
const MASTER = 0.6;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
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
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 0.25, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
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
  if (!value) play("start");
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

function noise(duration: number, filter: BiquadFilterType, freq: number, volume: number) {
  const a = ready();
  if (!a || !master || !noiseBuffer) return;
  const src = a.createBufferSource();
  src.buffer = noiseBuffer;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const bq = a.createBiquadFilter();
  bq.type = filter;
  bq.frequency.value = freq;
  const gain = a.createGain();
  const t = a.currentTime;
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  src.connect(bq).connect(gain).connect(master);
  src.start(t, Math.random() * 0.2, duration + 0.02);
}

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;

/** Plays one cue. */
export function play(cue: Cue) {
  switch (cue) {
    case "start":
      sweep(220, 660, 0.16, "square", 0.035);
      break;
    case "note": // a pencil scribble
      noise(0.05, "highpass", 2500, 0.05);
      setTimeout(() => noise(0.06, "highpass", 2800, 0.04), 70);
      break;
    case "message":
      note(E5, 0, 0.07, "square", 0.04);
      note(C6 * 0.84, 0.08, 0.1, "square", 0.04);
      break;
    case "chat":
      note(G5 * 0.8, 0, 0.05, "triangle", 0.035);
      break;
    case "scheme": // the boss assigns a mission: a sinister little descending riff
      [659.25, 523.25, 415.3].forEach((f, i) => note(f, i * 0.09, 0.12, "square", 0.04));
      note(311.13, 0.3, 0.28, "triangle", 0.05);
      break;
    case "question": // rising arpeggio: someone needs you
      [C5, E5, G5, C6].forEach((f, i) => note(f, i * 0.07, 0.1, "square", 0.045));
      break;
    case "review": // "hmm": feedback came back
      note(392, 0, 0.12, "triangle", 0.05);
      note(349.23, 0.13, 0.2, "triangle", 0.05);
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

/** One keyboard click (soft, slightly random). */
export function keyClick() {
  noise(0.018, "bandpass", 2600 + Math.random() * 1600, 0.035);
}

/** One footstep. */
export function footstep() {
  noise(0.035, "lowpass", 500, 0.05);
}
