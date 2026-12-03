// Pixel-art primitives. One art pixel = P office units. Sprites are written
// as text grids (one character per pixel, "." is transparent) and drawn as
// SVG rects, with same-colour runs in a row merged into one rect. Colours can
// be CSS variables, so the same art follows the light and dark themes.
import { type ReactNode, memo } from "react";

/** Office units per art pixel. */
export const P = 3;

/** Snaps an office coordinate to the pixel grid, so edges stay crisp. */
export const snap = (v: number) => Math.round(v / P) * P;

export type Palette = Record<string, string>;

export interface Run {
  x: number;
  y: number;
  w: number;
  color: string;
}

const cache = new Map<string, Run[]>();
// A fast path in front of `cache`: people's rows and palettes come from caches
// that return the same objects for the same inputs (see person.ts), so a lookup
// by identity skips building the string key, which costs more than the runs for
// a sprite redrawn often. Weak, so sprites built on the fly don't pile up.
const byIdentity = new WeakMap<readonly string[], WeakMap<Readonly<Palette>, Run[]>>();

/** Rows of characters → merged horizontal runs. Unknown characters are skipped. */
export function toRuns(rows: readonly string[], palette: Readonly<Palette>): Run[] {
  let forRows = byIdentity.get(rows);
  const fast = forRows?.get(palette);
  if (fast) return fast;
  const runs = runsByContent(rows, palette);
  if (!forRows) {
    forRows = new WeakMap();
    byIdentity.set(rows, forRows);
  }
  forRows.set(palette, runs);
  return runs;
}

function runsByContent(rows: readonly string[], palette: Readonly<Palette>): Run[] {
  const key = `${rows.join("\n")}|${JSON.stringify(palette)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const runs: Run[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      const color = palette[ch];
      if (ch === "." || !color) {
        x++;
        continue;
      }
      let w = 1;
      while (row[x + w] === ch) w++;
      runs.push({ x, y, w, color });
      x += w;
    }
  });
  if (cache.size > 500) cache.clear();
  cache.set(key, runs);
  return runs;
}

interface SpriteProps {
  rows: readonly string[];
  palette: Readonly<Palette>;
  x: number;
  y: number;
  className?: string;
  flip?: boolean;
}

// A number for each rows array and palette object, so a sprite can tell one drawing from another cheaply.
const ids = new WeakMap<object, number>();
let lastId = 0;
function idOf(o: object): number {
  let id = ids.get(o);
  if (id === undefined) {
    id = ++lastId;
    ids.set(o, id);
  }
  return id;
}

/** Draws a text-grid sprite with its top-left corner at (x, y) office units. */
export const Sprite = memo(function Sprite({ rows, palette, x, y, className, flip }: SpriteProps) {
  const width = rows[0]?.length ?? 0;
  const transform = flip
    ? `translate(${snap(x) + width * P} ${snap(y)}) scale(${-P} ${P})`
    : `translate(${snap(x)} ${snap(y)}) scale(${P})`;
  // Keyed on the drawing: when a person turns or changes pose, React swaps in
  // a freshly built <g> (one change to the page) instead of patching most of
  // its 70-odd rects one by one.
  return (
    <g key={`${idOf(rows)}-${idOf(palette)}`} className={className} transform={transform} shapeRendering="crispEdges">
      {toRuns(rows, palette).map((r) => (
        <rect key={`${r.x}-${r.y}`} x={r.x} y={r.y} width={r.w} height={1} fill={r.color} />
      ))}
    </g>
  );
});

/** A block of pixels: x, y, w, h in art pixels, relative to a <PixelGroup>. */
export function Px({ x, y, w, h, c, className }: { x: number; y: number; w: number; h: number; c?: string; className?: string }) {
  return <rect x={x} y={y} width={w} height={h} fill={c} className={className} />;
}

/** Puts children on the pixel grid at an office position: inside, units are art pixels. */
export function PixelGroup({ x, y, children, className }: { x: number; y: number; children: ReactNode; className?: string }) {
  return (
    <g className={className} transform={`translate(${snap(x)} ${snap(y)}) scale(${P})`} shapeRendering="crispEdges">
      {children}
    </g>
  );
}
