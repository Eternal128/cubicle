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

// Built rows, by everything that shapes them. The office redraws people every
// frame they move; handing back the same array for the same frame lets the
// memoised <Sprite> skip its work and toRuns() find its runs by identity.
// The key space is small (styles × facings × frames × costumes), so it never needs pruning.
const rowsCache = new Map<string, readonly string[]>();

/** The rows for one frame. Side frames face right; flip the sprite for left. Same inputs, same (shared, read-only) array. */
export function personRows(style: HairStyle, facing: Facing, frame: Frame, costume?: Costume): readonly string[] {
  // Every costume field that's on goes in the key, so a field added later can't share a cached drawing by mistake.
  const worn = costume ? (Object.keys(costume) as (keyof Costume)[]).filter((k) => costume[k]).sort().join("+") : "";
  const key = `${style}|${facing}|${frame}|${worn}`;
  const hit = rowsCache.get(key);
  if (hit) return hit;
  const rows = Object.freeze(buildRows(style, facing, frame, costume));
  rowsCache.set(key, rows);
  return rows;
}

function buildRows(style: HairStyle, facing: Facing, frame: Frame, costume?: Costume): string[] {
  let rows: string[];
  if (facing === "left" || facing === "right") {
    const legs = frame === "stepA" ? LEGS_SIDE_STEP : LEGS_SIDE_STAND;
    rows = [...HEAD_SIDE[style], ...BODY_SIDE, ...legs];
  } else {
    const head = facing === "up" ? HEAD_BACK[style] : HEAD_FRONT[style];
    const body = frame === "typeA" ? BODY_TYPE_A : frame === "typeB" ? BODY_TYPE_B : facing === "up" ? BODY_BACK : BODY_FRONT;
    const legs = frame === "stepA" ? LEGS_STEP_A : frame === "stepB" ? LEGS_STEP_B : frame === "sit" ? LEGS_SIT : LEGS_STAND;
    rows = [...head, ...body, ...legs];
  }
  return costume ? wear(rows, facing, costume) : rows;
}

// ---- costumes ----
//   C cape   c cape shade   O gold (monocle, chain)

export interface Costume {
  cape?: boolean;
  monocle?: boolean;
}

const BODY_ROWS = [8, 9, 10, 11, 12, 13, 14];

function setPixel(rows: string[], y: number, x: number, ch: string, onlyOver?: string) {
  const row = rows[y];
  if (!row || x < 0 || x >= row.length) return;
  if (onlyOver !== undefined && !onlyOver.includes(row[x]!)) return;
  rows[y] = row.slice(0, x) + ch + row.slice(x + 1);
}

/** Puts a costume on a set of rows (a copy; the base frames are shared). */
export function wear(base: readonly string[], facing: Facing, costume: Costume): string[] {
  const rows = [...base];
  if (costume.cape) {
    if (facing === "up") {
      // Seen from behind: the cape covers the back, down past the knees.
      for (const y of BODY_ROWS) {
        for (let x = 1; x <= 10; x++) setPixel(rows, y, x, x === 1 || x === 10 ? "c" : "C", "TtSPB");
        setPixel(rows, y, 0, "c", ".");
        setPixel(rows, y, 11, "c", ".");
      }
    } else if (facing === "down") {
      // From the front: the cape shows at both sides, with a gold clasp.
      for (const y of BODY_ROWS) {
        setPixel(rows, y, 0, "C", ".");
        setPixel(rows, y, 11, "C", ".");
        setPixel(rows, y, 1, "c", ".");
        setPixel(rows, y, 10, "c", ".");
      }
      setPixel(rows, 8, 5, "O", "T");
      setPixel(rows, 8, 6, "O", "T");
    } else {
      // From the side (drawn facing right): the cape trails behind, on the left.
      for (const y of BODY_ROWS) {
        setPixel(rows, y, 0, "c", ".");
        setPixel(rows, y, 1, "C", ".k");
        if (y > 9) setPixel(rows, y, 2, "C", ".");
      }
    }
  }
  if (costume.monocle) {
    if (facing === "down") {
      setPixel(rows, 5, 7, "O", "e");
      setPixel(rows, 6, 8, "O", "S");
    } else if (facing === "left" || facing === "right") {
      setPixel(rows, 5, 8, "O", "e");
    }
  }
  return rows;
}

// ---- the cast ----

interface Look {
  style: HairStyle;
  costume?: Costume;
  hair: string;
  hairShade: string;
  skin: string;
  shirt: string;
  shirtShade: string;
  trousers: string;
}

const SKIN = { a: "#f5d0b5", b: "#e0a782", c: "#b97a56", d: "#8a5a3c" };

const LOOKS: Record<string, Look> = {
  // The lead: an evil-genius boss in a dark suit, a purple cape and a gold monocle.
  [LEAD_NAME]: {
    style: "short",
    hair: "#1c1924",
    hairShade: "#0d0b12",
    skin: SKIN.b,
    shirt: "#2c2838",
    shirtShade: "#d9b44a",
    trousers: "#211f2b",
    costume: { cape: true, monocle: true },
  },
  Ada: { style: "long", hair: "#8a4b2a", hairShade: "#6a361c", skin: SKIN.a, shirt: "#e8743b", shirtShade: "#c75d29", trousers: "#384160" },
  Linus: { style: "short", hair: "#e3c26a", hairShade: "#c4a24c", skin: SKIN.a, shirt: "#2aa198", shirtShade: "#1f827a", trousers: "#3b3f52" },
  Grace: { style: "long", hair: "#1f1a22", hairShade: "#121015", skin: SKIN.c, shirt: "#d6497f", shirtShade: "#b23766", trousers: "#2e3348" },
  Alan: { style: "curly", hair: "#5a3a22", hairShade: "#3f2816", skin: SKIN.b, shirt: "#5f9a3a", shirtShade: "#4a7c2c", trousers: "#3a3a46" },
  Barbara: { style: "curly", hair: "#b8442e", hairShade: "#94321f", skin: SKIN.a, shirt: "#8b63d9", shirtShade: "#7049bf", trousers: "#353a52" },
  Dennis: { style: "short", hair: "#6b6b6b", hairShade: "#4e4e4e", skin: SKIN.c, shirt: "#c9a227", shirtShade: "#a6851c", trousers: "#33384a" },
  Fran: { style: "short", hair: "#9c5b3c", hairShade: "#7a4329", skin: SKIN.b, shirt: "#4f9fd9", shirtShade: "#3a82ba", trousers: "#2f3346" },
  Guido: { style: "curly", hair: "#2b2320", hairShade: "#1a1412", skin: SKIN.c, shirt: "#e05a5a", shirtShade: "#bd4444", trousers: "#373b4c" },
  // QA (when hired): a lab coat white with a teal collar.
  Margaret: { style: "long", hair: "#c9c2b8", hairShade: "#a59e94", skin: SKIN.b, shirt: "#eef1f4", shirtShade: "#3aa3a0", trousers: "#2c3144" },
  // The reviewer (when hired): grey hair, a navy cardigan.
  Edsger: { style: "short", hair: "#9a9a9a", hairShade: "#767676", skin: SKIN.a, shirt: "#3f4f7d", shirtShade: "#2f3c62", trousers: "#2a2e3c" },
  // The auditors (when hired): Radia in security black, Vint in a tweed jacket, Donald in a stopwatch-red jumper.
  Radia: { style: "long", hair: "#3b2a24", hairShade: "#271b16", skin: SKIN.c, shirt: "#2c2f3a", shirtShade: "#1d1f27", trousers: "#3a3f55" },
  Vint: { style: "short", hair: "#d9d4cc", hairShade: "#b5afa6", skin: SKIN.a, shirt: "#8a6a43", shirtShade: "#6d5233", trousers: "#2f3346" },
  Donald: { style: "short", hair: "#e3ded6", hairShade: "#c1bbb2", skin: SKIN.b, shirt: "#c2473d", shirtShade: "#9e3830", trousers: "#2c3144" },
  Ken: { style: "curly", hair: "#151215", hairShade: "#000000", skin: SKIN.d, shirt: "#b5653a", shirtShade: "#934f2b", trousers: "#353845" },
};

const FALLBACK: Look = LOOKS.Ada!;

export function lookFor(name: string): Look {
  return LOOKS[name] ?? FALLBACK;
}

// One palette per look, built once, for the same reason as rowsCache: a new
// object every render would defeat the memoised <Sprite>. Keyed on the look,
// so unknown names (which share the fallback look) share one palette too.
const paletteCache = new Map<Look, Readonly<Palette>>();

/** The colours for a person. Same name, same (shared, read-only) object. */
export function paletteFor(name: string): Readonly<Palette> {
  const look = lookFor(name);
  const hit = paletteCache.get(look);
  if (hit) return hit;
  const palette = Object.freeze(buildPalette(look));
  paletteCache.set(look, palette);
  return palette;
}

function buildPalette(look: Look): Palette {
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
    C: "#6b34b8",
    c: "#4a2287",
    O: "#f2c94c",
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
export function allPersonFrames(): (readonly string[])[] {
  const out: (readonly string[])[] = [];
  for (const style of ["short", "long", "curly"] as const) {
    for (const facing of ["down", "up", "right"] as const) {
      for (const frame of ["stand", "stepA", "stepB", "typeA", "typeB", "sit"] as const) {
        out.push(personRows(style, facing, frame));
        out.push(personRows(style, facing, frame, { cape: true, monocle: true }));
      }
    }
  }
  return out;
}
