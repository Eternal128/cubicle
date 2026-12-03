// What the people layer draws, apart from where: who is shown, in what order,
// in which pose and direction, and who shares the sofa's row of names.
// People.tsx works this out every frame but only re-renders when it changes;
// positions go straight to the DOM. Kept pure so it's unit-tested.
import type { Facing } from "./pixel/person.js";
import type { Pose } from "./pixel/PixelPerson.js";
import { snap } from "./pixel/Px.js";
import type { Point } from "./paths.js";

/** One person this frame, at a position already on the pixel grid. */
export interface Placed {
  id: string;
  x: number;
  y: number;
  pose: Pose;
  facing: Facing;
  /** Settled in the lounge (on the sofa or standing by it). */
  lounge: boolean;
}

export interface Scene {
  /** Back to front: people lower on screen are drawn later, so they stand in front. */
  order: string[];
  looks: Record<string, { pose: Pose; facing: Facing }>;
  /**
   * Two or more on the sofa sit closer than their tags are wide, so they share
   * one row of names above it (LoungeTag): who, left to right, and where. One
   * person on the sofa keeps their own tag. Sitters don't move, so this only
   * changes when someone sits down or gets up.
   */
  sofa: { ids: string[]; x: number; y: number } | null;
}

export const EMPTY_SCENE: Scene = { order: [], looks: {}, sofa: null };

/** Whole art pixels only, so sprites stay crisp while they move. */
export function onGrid(p: Point): Point {
  return { x: snap(p.x), y: snap(p.y) };
}

/** The scene for people given in team order. Ties keep team order. */
export function sceneOf(placed: readonly Placed[]): Scene {
  const byY = [...placed].sort((a, b) => a.y - b.y);
  const looks: Scene["looks"] = {};
  for (const p of placed) looks[p.id] = { pose: p.pose, facing: p.facing };
  const loungers = byY.filter((p) => p.lounge).sort((a, b) => a.x - b.x);
  const sofa =
    loungers.length >= 2
      ? { ids: loungers.map((p) => p.id), x: (loungers[0]!.x + loungers.at(-1)!.x) / 2, y: Math.min(...loungers.map((p) => p.y)) }
      : null;
  return { order: byY.map((p) => p.id), looks, sofa };
}

function sameSofa(a: Scene["sofa"], b: Scene["sofa"]): boolean {
  if (!a || !b) return a === b;
  return a.x === b.x && a.y === b.y && a.ids.length === b.ids.length && a.ids.every((id, i) => id === b.ids[i]);
}

/** True when the two scenes draw the same thing, so React has nothing to do. */
export function sameScene(a: Scene, b: Scene): boolean {
  if (a.order.length !== b.order.length) return false;
  for (let i = 0; i < a.order.length; i++) {
    const id = a.order[i]!;
    if (id !== b.order[i]) return false;
    const la = a.looks[id];
    const lb = b.looks[id];
    if (la?.pose !== lb?.pose || la?.facing !== lb?.facing) return false;
  }
  return sameSofa(a.sofa, b.sofa);
}

/** The SVG transform that puts a person, or their name tag, at a spot. */
export const translate = (x: number, y: number) => `translate(${x} ${y})`;
