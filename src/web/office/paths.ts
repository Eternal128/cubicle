// Where people can stand, and how they walk between places without going
// through walls or furniture. Pure geometry on top of layoutOffice(), so it's
// unit-tested.
//
// The office has two corridors running top to bottom and one across the
// middle. Every spot knows its way out: a few steps along its room's walkway
// to a doorway, ending on a corridor. A walk is: out of the first room, along
// the corridors, and in to the second. Two spots in the same room meet on the
// room's walkway without leaving it.
import { AISLE_BELOW, type Corridors, laneFor, type OfficeLayout, sofaWalkway, walkwayBelow } from "./layout.js";

export interface Point {
  x: number;
  y: number;
  /** On a walkway that runs up and down (the floor's edge walkways, a doorway's column): fine to walk along vertically. */
  v?: boolean;
}

export interface Spot extends Point {
  /** The room it's in: spots in the same room walk there directly. */
  room: string;
  /** Standing on a walkway (not at a desk or on the sofa): another walker can meet it there directly. */
  onWalkway?: boolean;
  /** The way out: points from the spot to a corridor, the last one on a corridor's centre line. */
  out: Point[];
}

export interface Places {
  corridors: Corridors;
  leadDesk: Spot;
  /** Standing next to the lead's desk. */
  leadVisit: Spot;
  /** The builders' desks, then each hired checker's (the same order as deskAgents()). */
  workerDesks: Spot[];
  /** Standing next to each of those desks, e.g. when the lead drops by. */
  visit: Spot[];
  tray: Spot;
  whiteboard: Spot;
  /** The sofa's SOFA_SEATS seats. */
  sofa: Spot[];
}

/** Seats on the sofa. A bigger crowd shares them (their names share one row). */
export const SOFA_SEATS = 3;

export function places(layout: OfficeLayout): Places {
  const { c1x, c2x, h1y } = layout.corridors;

  // The lead's office: out along the walkway below the desk, through the door on the right.
  const lead = layout.lead.seat;
  const leadWalk = walkwayBelow(layout.lead);
  const inLead = (x: number, y: number): Spot => ({ x, y, room: "lead", out: [{ x, y: leadWalk }, { x: c1x, y: leadWalk }] });

  // The engineering floor: along a row's aisle to the nearest walkway at the floor's edge, then down and out.
  // The edge walkways pass the bottom aisle, where the hand-in table is, so a walk there needn't leave the floor.
  const bottomAisle = layout.tray.y - 24;
  const onFloor = (x: number, y: number, aisleY: number, onWalkway = false): Spot => {
    const lane = laneFor(x);
    return {
      x,
      y,
      room: "eng",
      ...(onWalkway ? { onWalkway } : {}),
      out: [{ x, y: aisleY }, { x: lane, y: aisleY, v: true }, { x: lane, y: bottomAisle, v: true }, { x: lane, y: h1y, v: true }],
    };
  };
  const aisleUnder = (s: { room: { y: number; h: number } }) => s.room.y + s.room.h + AISLE_BELOW;
  const builders = layout.workers.map((s) => onFloor(s.seat.cx, s.seat.cy, aisleUnder(s)));
  const builderVisits = layout.workers.map((s) => onFloor(s.seat.cx + 38, s.seat.cy + 8, aisleUnder(s)));

  // Checkers' rooms: rooms below the floor open at the top, by the walkway beside the desk; rooms on the right open on the left.
  const hired = layout.checkRooms.filter((c) => c.hired);
  const desks = hired.map((c): Spot => {
    const { cx, cy } = c.seat.seat;
    // Below the floor: along the walkway below the chair to the door's column, then up and out.
    if (c.room.y > h1y) {
      const walk = walkwayBelow(c.seat);
      return { x: cx, y: cy, room: c.role, out: [{ x: cx, y: walk }, { x: c.visit.x, y: walk, v: true }, { x: c.visit.x, y: h1y, v: true }] };
    }
    const walk = walkwayBelow(c.seat);
    return { x: cx, y: cy, room: c.role, out: [{ x: cx, y: walk }, { x: c2x, y: walk }] };
  });
  const visits = hired.map((c): Spot => {
    if (c.room.y > h1y) return { x: c.visit.x, y: c.visit.y, v: true, onWalkway: true, room: c.role, out: [{ x: c.visit.x, y: h1y, v: true }] };
    const walk = walkwayBelow(c.seat);
    return { x: c.visit.x, y: c.visit.y, room: c.role, out: [{ x: c.visit.x, y: walk }, { x: c2x, y: walk }] };
  });

  // The lounge: three seats on the sofa, out along the walkway in front of it.
  const sofaWalk = sofaWalkway(layout.lounge);
  const sofa = [0.2, 0.8, 0.5].map((f): Spot => {
    const x = layout.lounge.x + layout.lounge.w * f;
    return { x, y: layout.lounge.y + 24, room: "lounge", out: [{ x, y: sofaWalk }, { x: c1x, y: sofaWalk }] };
  });

  const wb = layout.whiteboard;
  const wbAisle = wb.y + wb.h + 24;
  return {
    corridors: layout.corridors,
    leadDesk: inLead(lead.cx, lead.cy),
    leadVisit: inLead(lead.cx + 40, lead.cy + 10),
    workerDesks: [...builders, ...desks],
    visit: [...builderVisits, ...visits],
    // Above the hand-in table, on the bottom aisle; in front of the whiteboard, on its aisle.
    tray: onFloor(layout.tray.x + layout.tray.w / 2, bottomAisle, bottomAisle, true),
    whiteboard: onFloor(wb.x + 60, wbAisle, wbAisle, true),
    sofa,
  };
}

/** The turns along the corridors between two points on their centre lines (not including the points). */
function alongCorridors(a: Point, b: Point, c: Corridors): Point[] {
  const onC1 = (p: Point) => p.x === c.c1x;
  const onC2 = (p: Point) => p.x === c.c2x;
  if ((onC1(a) && onC1(b)) || (onC2(a) && onC2(b))) return [];
  // Anything else meets on the corridor across the middle.
  const toMiddle = (p: Point) => (onC1(p) ? [{ x: c.c1x, y: c.h1y }] : onC2(p) ? [{ x: c.c2x, y: c.h1y }] : []);
  return [...toMiddle(a), ...toMiddle(b).reverse()];
}

/** A walk from `from` to `to` as a list of points, start and end included. */
export function route(from: Spot, to: Spot, p: Places): Point[] {
  if (from.x === to.x && from.y === to.y) return [{ x: from.x, y: from.y }];
  if (from.room === to.room) {
    // Meet on the room's walkway: the first steps out of each spot that line up, along a walkway that runs
    // across (same y) or up and down (same x, both on a vertical walkway). A spot at a desk or on the sofa
    // can't be a meeting point itself (the seats in a row line up, with people in them); one on a walkway can.
    const mine = [from, ...from.out];
    const theirs = [to, ...to.out];
    let best: { i: number; j: number } | null = null;
    for (const [i, a] of mine.entries()) {
      for (const [j, b] of theirs.entries()) {
        if ((i === 0 && !from.onWalkway) || (j === 0 && !to.onWalkway)) continue;
        const meet = a.y === b.y || (a.x === b.x && a.v === true && b.v === true);
        if (meet && (best === null || i + j < best.i + best.j)) best = { i, j };
      }
    }
    if (best !== null) return simplify([...mine.slice(0, best.i + 1), ...theirs.slice(0, best.j + 1).reverse()]);
  }
  const a = from.out[from.out.length - 1] ?? from;
  const b = to.out[to.out.length - 1] ?? to;
  return simplify([from, ...from.out, ...alongCorridors(a, b, p.corridors), ...[...to.out].reverse(), to]);
}

/** Drops repeated points and points in the middle of a straight line. */
export function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const pt of points) {
    const last = out[out.length - 1];
    if (last && last.x === pt.x && last.y === pt.y) continue;
    const prev = out[out.length - 2];
    if (prev && last && ((prev.x === last.x && last.x === pt.x) || (prev.y === last.y && last.y === pt.y))) out.pop();
    out.push({ x: pt.x, y: pt.y });
  }
  return out;
}

export function length(path: Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y);
  return total;
}

/** The point `distance` along the path (clamped to its ends). */
export function pointAt(path: Point[], distance: number): Point {
  if (path.length === 0) return { x: 0, y: 0 };
  let left = Math.max(0, distance);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= seg) {
      const t = seg === 0 ? 0 : left / seg;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    left -= seg;
  }
  const end = path[path.length - 1]!;
  return { x: end.x, y: end.y };
}
