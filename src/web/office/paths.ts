// Where people can stand, and how they walk between places without going
// through walls. Pure geometry on top of layoutOffice(), so it's unit-tested.
//
// The office has one vertical corridor between the lead's room and the
// cubicles, and horizontal aisles: one under each cubicle row, one above the
// tray and lounge, one in front of the whiteboard. The lead's room opens onto
// the corridor through its door. Every walk is: leave your spot to its aisle,
// walk the aisle to the corridor, walk the corridor to the other aisle, and in.
import { type OfficeLayout, WALKWAY } from "./layout.js";

export interface Point {
  x: number;
  y: number;
}

export interface Spot extends Point {
  /** The aisle this spot opens onto (its y). */
  aisleY: number;
  /** Inside a checker's room: walk across to the door's x, then out through the top wall. */
  doorX?: number;
  /** Inside the lead's room: leave through the door. */
  inLeadRoom?: boolean;
}

export interface Places {
  corridorX: number;
  door: Point;
  leadDesk: Spot;
  workerDesks: Spot[];
  /** Standing next to a worker, e.g. when the lead drops by. */
  visit: Spot[];
  /** Standing next to the lead's desk. */
  leadVisit: Spot;
  tray: Spot;
  whiteboard: Spot;
  sofa: Spot[];
}

export function places(layout: OfficeLayout): Places {
  const lead = layout.lead;
  const room = lead.room;
  const firstCube = layout.workers[0]?.room ?? layout.vacant[0];
  const gridX = firstCube ? firstCube.x : room.x + room.w + 30;
  const corridorX = (room.x + room.w + gridX) / 2;
  const door = { x: room.x + room.w - 6, y: room.y + room.h - 45 };
  const upperAisle = layout.tray.y - WALKWAY / 2;
  const aisleUnder = (s: { room: { y: number; h: number } }) => s.room.y + s.room.h + WALKWAY / 2;

  // Builders, then each checker in their room (the same order as deskAgents()).
  const wingAisle = (r: { room: { y: number } }) => r.room.y - WALKWAY / 2;
  const workerDesks = [
    ...layout.workers.map((s) => ({ x: s.seat.cx, y: s.seat.cy, aisleY: aisleUnder(s) })),
    ...layout.checkRooms.map((r) => ({ x: r.seat.seat.cx, y: r.seat.seat.cy, aisleY: wingAisle(r), doorX: r.doorX })),
  ];
  const visit = [
    ...layout.workers.map((s) => ({ x: s.seat.cx + 38, y: s.seat.cy + 8, aisleY: aisleUnder(s) })),
    // A visitor stands in the room's walkway, beside the desk.
    ...layout.checkRooms.map((r) => ({ x: r.doorX, y: r.seat.seat.cy + 8, aisleY: wingAisle(r), doorX: r.doorX })),
  ];

  const sofaLeft = layout.lounge.x + 4;
  const sofaW = layout.lounge.w - 58;
  const sofa = [0.28, 0.72, 0.5].map((f) => ({ x: sofaLeft + sofaW * f, y: layout.lounge.y + 24, aisleY: upperAisle }));

  const wbY = layout.whiteboard.y + layout.whiteboard.h + WALKWAY / 2;
  return {
    corridorX,
    door,
    leadDesk: { x: lead.seat.cx, y: lead.seat.cy, aisleY: door.y, inLeadRoom: true },
    leadVisit: { x: lead.seat.cx + 40, y: lead.seat.cy + 10, aisleY: door.y, inLeadRoom: true },
    workerDesks,
    visit,
    tray: { x: layout.tray.x + layout.tray.w / 2, y: upperAisle, aisleY: upperAisle },
    whiteboard: { x: layout.whiteboard.x + 60, y: wbY, aisleY: wbY },
    sofa,
  };
}

/** The steps from a spot out to its aisle (not including the spot itself). */
function toAisle(spot: Spot): Point[] {
  if (spot.doorX !== undefined) return [{ x: spot.doorX, y: spot.y }, { x: spot.doorX, y: spot.aisleY }];
  return [{ x: spot.x, y: spot.aisleY }];
}

/** The steps from a spot out to the corridor (not including the spot itself). */
function exit(spot: Spot, p: Places): Point[] {
  if (spot.inLeadRoom) return [{ x: spot.x, y: p.door.y }, { x: p.door.x, y: p.door.y }, { x: p.corridorX, y: p.door.y }];
  return [...toAisle(spot), { x: p.corridorX, y: spot.aisleY }];
}

/** A walk from `from` to `to` as a list of points, start and end included. */
export function route(from: Spot, to: Spot, p: Places): Point[] {
  if (from.x === to.x && from.y === to.y) return [{ x: from.x, y: from.y }];

  let points: Point[];
  if (from.inLeadRoom && to.inLeadRoom) {
    points = [from, { x: to.x, y: from.y }, to];
  } else if (!from.inLeadRoom && !to.inLeadRoom && from.aisleY === to.aisleY) {
    // Same aisle: no need for the corridor.
    points = [from, ...toAisle(from), ...toAisle(to).reverse(), to];
  } else {
    points = [from, ...exit(from, p), ...exit(to, p).reverse(), to];
  }
  return simplify(points);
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
