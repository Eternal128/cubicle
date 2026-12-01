// The people: 12×17 pixel characters, drawn from text grids.
//
//   k outline   H hair   h hair shade   S skin   s skin shade   e eyes
//   T shirt     t shirt shade           P trousers             B shoes
//
// Each character mixes a hair style with a palette, so the whole team comes
// from one template. Frames: front, back and side, each with a two-step walk,
// plus a typing pose for the back view (seated at a desk).
import { LEAD_NAME } from "../../../shared/names.js";
import type { Palette } from "./Px.js";

export const PERSON_W = 12;
export const PERSON_H = 17;

export type Facing = "down" | "up" | "left" | "right";
export type HairStyle = "short" | "long" | "curly";

// ---- heads ----

const HEAD_FRONT: Record<HairStyle, string[]> = {
  short: [
    "...kkkkkk...",
    "..kHHHHHHk..",
    ".kHHHHHHHHk.",
    ".kHhHHHHhHk.",
    ".kHSSSSSSHk.",
    ".kSSeSSeSSk.",
    ".kSSSSSSSSk.",
    "..kSSssSSk..",
  ],
  long: [
    "...kkkkkk...",
    "..kHHHHHHk..",
    ".kHHHHHHHHk.",
    "kHHhHHHHhHHk",
    "kHHSSSSSSHHk",
    "kHSSeSSeSSHk",
    "kHSSSSSSSSHk",
    "kHHkSssSkHHk",
  ],
  curly: [
    "..kHkHkHk...",
    ".kHhHhHhHHk.",
    "kHhHHhHHhHHk",
    "kHHhHHHhHHHk",
    ".kHSSSSSSHk.",
    ".kSSeSSeSSk.",
    ".kSSSSSSSSk.",
    "..kSSssSSk..",
  ],
};

const HEAD_BACK: Record<HairStyle, string[]> = {
  short: [
    "...kkkkkk...",
    "..kHHHHHHk..",
    ".kHHHHHHHHk.",
    ".kHHHHHHHHk.",
    ".kHHhHHhHHk.",
    ".kHHHHHHHHk.",
    ".kSHHHHHHSk.",
    "..kSSSSSSk..",
  ],
  long: [
    "...kkkkkk...",
    "..kHHHHHHk..",
    ".kHHHHHHHHk.",
    "kHHHHHHHHHHk",
    "kHHhHHHHhHHk",
    "kHHHHHHHHHHk",
    "kHHHhHHhHHHk",
    "kHHHHHHHHHHk",
  ],
  curly: [
    "..kHkHkHk...",
    ".kHhHhHhHHk.",
    "kHhHHhHHhHHk",
    "kHHhHHHhHHHk",
    ".kHhHHhHHhk.",
    ".kHHhHHhHHk.",
    ".kSHHHHHHSk.",
    "..kSSSSSSk..",
  ],
};

const HEAD_SIDE: Record<HairStyle, string[]> = {
  short: [
    "...kkkkkk...",
    "..kHHHHHHk..",
    ".kHHHHHHHHk.",
    ".kHhHHHHHHk.",
    ".kHHHHSSSSk.",
    ".kHHHSSSeSk.",
    ".kHHSSSSSSk.",
    "..kHSSSsSk..",
  ],
  long: [
    "...kkkkkk...",
    "..kHHHHHHk..",
    ".kHHHHHHHHk.",
    "kHHhHHHHHHk.",
    "kHHHHHSSSSk.",
    "kHHHHSSSeSk.",
    "kHHHSSSSSSk.",
    "kHHHkSSsSk..",
  ],
  curly: [
    "..kHkHkHk...",
    ".kHhHhHhHHk.",
    "kHhHHhHHhHk.",
    "kHHhHHSSSSk.",
    ".kHHhSSSSSk.",
    ".kHHHSSSeSk.",
    ".kHHSSSSSSk.",
    "..kHSSSsSk..",
  ],
};

// ---- bodies ----

const BODY_FRONT = [
  "..kkTTTTkk..",
  ".kTTTTTTTTk.",
  ".kTtTTTTtTk.",
  ".kSkTTTTkSk.",
  "..kPPPPPPk..",
];
const BODY_BACK = [
  "..kkTTTTkk..",
  ".kTTTTTTTTk.",
  ".kTTtTTtTTk.",
  ".kSkTTTTkSk.",
  "..kPPPPPPk..",
];
/** Back view, arms up on the keyboard: frame A and B alternate while working. */
const BODY_TYPE_A = [
  "..kkTTTTkk..",
  ".kSTTTTTTTk.",
  ".kkTtTTtTSk.",
  "..kTTTTTTkk.",
  "..kPPPPPPk..",
];
const BODY_TYPE_B = [
  "..kkTTTTkk..",
  ".kTTTTTTTSk.",
  ".kSTtTTtTkk.",
  ".kkTTTTTTk..",
  "..kPPPPPPk..",
];
const BODY_SIDE = [
  "..kkkTTTkk..",
  "..kTTTTTTk..",
  "..kTTTTTTk..",
  "..kTTSSTTk..",
  "..kPPPPPPk..",
];

// ---- legs (4 rows) ----

const LEGS_STAND = ["..kPPkkPPk..", "..kPPkkPPk..", "..kBBkkBBk..", "..kkk..kkk.."];
const LEGS_STEP_A = ["..kPPkkPPk..", "..kPPkkBBk..", "..kBBk.kkk..", "..kkk......."];
const LEGS_STEP_B = ["..kPPkkPPk..", "..kBBkkPPk..", "..kkk.kBBk..", ".......kkk.."];
const LEGS_SIDE_STAND = ["...kPPPPk...", "...kPPPPk...", "...kBBBBBk..", "...kkkkkkk.."];
const LEGS_SIDE_STEP = ["..kPPkkPPk..", "..kPPk.kPPk.", ".kBBk...kBBk", ".kkk....kkk."];

/** Sitting on the sofa, facing out: the lap shows, the legs are tucked away. */
const LEGS_SIT = ["..kPPPPPPk..", "..kkkkkkkk..", "............", "............"];

export type Frame = "stand" | "stepA" | "stepB" | "typeA" | "typeB" | "sit";

/** The rows for one frame. Side frames face right; flip the sprite for left. */
export function personRows(style: HairStyle, facing: Facing, frame: Frame): string[] {
  if (facing === "left" || facing === "right") {
    const legs = frame === "stepA" ? LEGS_SIDE_STEP : LEGS_SIDE_STAND;
    return [...HEAD_SIDE[style], ...BODY_SIDE, ...legs];
  }
  const head = facing === "up" ? HEAD_BACK[style] : HEAD_FRONT[style];
  const body = frame === "typeA" ? BODY_TYPE_A : frame === "typeB" ? BODY_TYPE_B : facing === "up" ? BODY_BACK : BODY_FRONT;
  const legs = frame === "stepA" ? LEGS_STEP_A : frame === "stepB" ? LEGS_STEP_B : frame === "sit" ? LEGS_SIT : LEGS_STAND;
  return [...head, ...body, ...legs];
}

// ---- the cast ----

interface Look {
  style: HairStyle;
  hair: string;
  hairShade: string;
  skin: string;
  shirt: string;
  shirtShade: string;
  trousers: string;
}

const SKIN = { a: "#f5d0b5", b: "#e0a782", c: "#b97a56", d: "#8a5a3c" };

const LOOKS: Record<string, Look> = {
  [LEAD_NAME]: { style: "short", hair: "#3a2a24", hairShade: "#271b17", skin: SKIN.b, shirt: "#5b5bd6", shirtShade: "#4343b0", trousers: "#2f3346" },
  Ada: { style: "long", hair: "#8a4b2a", hairShade: "#6a361c", skin: SKIN.a, shirt: "#e8743b", shirtShade: "#c75d29", trousers: "#384160" },
  Linus: { style: "short", hair: "#e3c26a", hairShade: "#c4a24c", skin: SKIN.a, shirt: "#2aa198", shirtShade: "#1f827a", trousers: "#3b3f52" },
  Grace: { style: "long", hair: "#1f1a22", hairShade: "#121015", skin: SKIN.c, shirt: "#d6497f", shirtShade: "#b23766", trousers: "#2e3348" },
  Alan: { style: "curly", hair: "#5a3a22", hairShade: "#3f2816", skin: SKIN.b, shirt: "#5f9a3a", shirtShade: "#4a7c2c", trousers: "#3a3a46" },
  Barbara: { style: "curly", hair: "#b8442e", hairShade: "#94321f", skin: SKIN.a, shirt: "#8b63d9", shirtShade: "#7049bf", trousers: "#353a52" },
  Dennis: { style: "short", hair: "#6b6b6b", hairShade: "#4e4e4e", skin: SKIN.c, shirt: "#c9a227", shirtShade: "#a6851c", trousers: "#33384a" },
  Margaret: { style: "long", hair: "#c9c2b8", hairShade: "#a59e94", skin: SKIN.b, shirt: "#3d7cc9", shirtShade: "#2e63a6", trousers: "#2c3144" },
  Ken: { style: "curly", hair: "#151215", hairShade: "#000000", skin: SKIN.d, shirt: "#b5653a", shirtShade: "#934f2b", trousers: "#353845" },
};

const FALLBACK: Look = LOOKS.Ada!;

export function lookFor(name: string): Look {
  return LOOKS[name] ?? FALLBACK;
}

export function paletteFor(name: string): Palette {
  const look = lookFor(name);
  return {
    k: "#231c2b",
    H: look.hair,
    h: look.hairShade,
    S: look.skin,
    s: shade(look.skin),
    e: "#231c2b",
    T: look.shirt,
    t: look.shirtShade,
    P: look.trousers,
    B: "#231c2b",
  };
}

/** A slightly darker skin tone for the mouth and nose. */
function shade(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.round(v * 0.82));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/** All frames, for tests: every grid must be PERSON_W × PERSON_H. */
export function allPersonFrames(): string[][] {
  const out: string[][] = [];
  for (const style of ["short", "long", "curly"] as const) {
    for (const facing of ["down", "up", "right"] as const) {
      for (const frame of ["stand", "stepA", "stepB", "typeA", "typeB", "sit"] as const) out.push(personRows(style, facing, frame));
    }
  }
  return out;
}
