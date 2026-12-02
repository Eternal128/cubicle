// What the people layer draws, apart from where: who is shown, in what order,
// in which pose and direction, and how far each sofa sitter's name tag is
// lifted. People.tsx works this out every frame but only re-renders when it
// changes; positions go straight to the DOM. Kept pure so it's unit-tested.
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
}

export interface Scene {
  /** Back to front: people lower on screen are drawn later, so they stand in front. */
  order: string[];
  looks: Record<string, { pose: Pose; facing: Facing }>;
  /** How far up each name tag moves, in office units, so tags on the sofa don't overlap. */
  lifts: Record<string, number>;
}

export const EMPTY_SCENE: Scene = { order: [], looks: {}, lifts: {} };

/** Each sofa sitter's tag sits one row (22 units) above their left-hand neighbour's. */
const LIFT_STEP = 22;

/** Whole art pixels only, so sprites stay crisp while they move. */
export function onGrid(p: Point): Point {
  return { x: snap(p.x), y: snap(p.y) };
}

/** The scene for people given in team order. Ties keep team order. */
export function sceneOf(placed: readonly Placed[]): Scene {
  const byY = [...placed].sort((a, b) => a.y - b.y);
  const looks: Scene["looks"] = {};
  for (const p of placed) looks[p.id] = { pose: p.pose, facing: p.facing };
  const lifts: Scene["lifts"] = {};
  byY
    .filter((p) => p.pose === "lounging")
    .sort((a, b) => a.x - b.x)
    .forEach((p, i) => {
      if (i > 0) lifts[p.id] = i * LIFT_STEP;
    });
  return { order: byY.map((p) => p.id), looks, lifts };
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
    if ((a.lifts[id] ?? 0) !== (b.lifts[id] ?? 0)) return false;
  }
  return true;
}

/** The SVG transform that puts a person, or their name tag, at a spot. */
export const translate = (x: number, y: number) => `translate(${x} ${y})`;
