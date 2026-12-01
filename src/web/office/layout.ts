// Office geometry, on the floor plan from the big-office design prototype:
// three columns split by two corridors, with a corridor across the middle.
// Left: the lead's office and the lounge. Middle: the open engineering floor
// (builders, the whiteboard, the hand-in table), with the QA, accessibility
// and review rooms below it. Right: the security office, the performance lab
// and your desk. A pure function of the team, so it's unit-tested (no
// overlaps, every door on a corridor) and the SVG components only draw it.
import { type CheckerRole, CHECKERS } from "../../shared/checkers.js";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Seat {
  /** The room or desk bay. */
  room: Rect;
  /** The desk (top, front edge and legs). */
  desk: Rect;
  /** Where the person sits: the centre of their sprite. */
  seat: { cx: number; cy: number; r: number };
}

export type Side = "left" | "right" | "top" | "bottom";
export type Floor = "wood" | "carpet" | "tile" | "server";

/** A doorway: the side of the room it's on, and the gap along that side (its start and end). */
export interface Door {
  side: Side;
  from: number;
  to: number;
}

export type RoomKind = "lead" | "eng" | "lounge" | "you" | CheckerRole;

export interface Room {
  kind: RoomKind;
  rect: Rect;
  doors: Door[];
  floor: Floor;
}

/** Things in rooms, in art pixels at scale 1 (one art pixel is 3 units). */
export type PropKind = "rug" | "table" | "bookshelf" | "plant" | "sofa" | "cooler" | "pingpong" | "bench" | "safe" | "eyechart" | "rack" | "books";
const PROP_SIZE: Record<PropKind, [number, number]> = {
  rug: [44, 24],
  table: [12, 10],
  bookshelf: [18, 14],
  plant: [10, 16],
  sofa: [70, 14],
  cooler: [8, 16],
  pingpong: [40, 25],
  bench: [12, 14],
  safe: [11, 15],
  eyechart: [12, 15],
  rack: [10, 15],
  books: [13, 14],
};
/** What says what a checker's room is for. */
const ROOM_PROP: Record<CheckerRole, PropKind> = { qa: "bench", security: "safe", accessibility: "eyechart", performance: "rack", reviewer: "books" };

/** A piece of furniture: where it stands, drawn at `scale`. Flat ones (rugs) can be walked over; nothing else can. */
export interface Prop {
  kind: PropKind;
  room: RoomKind;
  rect: Rect;
  scale: number;
  flat?: boolean;
}

/** A checker's room: hired or not, it's on the plan; only a hired checker sits in it. */
export interface CheckRoom {
  role: CheckerRole;
  room: Rect;
  seat: Seat;
  hired: boolean;
  /** Where a visitor stands, beside the desk. */
  visit: { x: number; y: number };
}

export interface OfficeLayout {
  width: number;
  height: number;
  rooms: Room[];
  lead: Seat;
  /** The builders' desks on the engineering floor. */
  workers: Seat[];
  /** Empty desks that complete the last row, so a small team doesn't leave the floor bare. */
  vacant: Rect[];
  /** Every checker's room, in check order. */
  checkRooms: CheckRoom[];
  whiteboard: Rect;
  /** Where builders hand finished work in, and checkers collect it. */
  tray: Rect;
  /** The sofa, in the lounge. */
  lounge: Rect;
  /** Everything else in the rooms, drawn and walked around. */
  props: Prop[];
  /** Your desk's furniture: what's ready for you, and your questions. */
  yours: Rect;
  corridors: Corridors;
}

/** The corridors' centre lines: the two vertical ones, and the one across the middle. */
export interface Corridors {
  c1x: number;
  c2x: number;
  h1y: number;
  top: number;
  bottom: number;
}

// The prototype's plan at 80% of its size, so people and name tags stay
// readable when the office fits the screen. One art pixel is 3 units.
export const OFFICE_WIDTH = 1536;
/** The top wall, tall enough for windows. */
export const WALL = 72;
const EDGE = 24;
const BUILDING_BOTTOM = 956;
/** Room left at the bottom for the caption and dock that float over the office. */
export const HUD_SPACE = 100;
const C1 = { x: 344, w: 48 };
const C2 = { x: 1144, w: 48 };
const H1 = { y: 572, h: 48 };
/** A doorway is wide enough for one person (an avatar is about 42 units across). */
const DOOR = 72;
/** Walkways inside rooms are wide enough for a person too. */
export const WALKWAY = 50;
/** Desk height in office units (20 art pixels: top, front edge and legs). */
export const DESK_H = 60;
/** How far below a seat its room's walkway runs, clear of the chair. */
const BELOW_CHAIR = 52;

const LEAD: Rect = { x: EDGE, y: WALL, w: C1.x - EDGE, h: 364 };
const LOUNGE: Rect = { x: EDGE, y: LEAD.y + LEAD.h, w: C1.x - EDGE, h: BUILDING_BOTTOM - (LEAD.y + LEAD.h) };
const ENG: Rect = { x: C1.x + C1.w, y: WALL, w: C2.x - (C1.x + C1.w), h: H1.y - WALL };
/** The engineering floor's two walkways, down its left and right edges to its two wide openings. */
const LANES = [ENG.x + 36, ENG.x + ENG.w - 36] as const;
const BOTTOM_ROW_Y = H1.y + H1.h;
const BOTTOM_ROW_W = ENG.w / 3;
const RIGHT_X = C2.x + C2.w;
const RIGHT_W = OFFICE_WIDTH - EDGE - RIGHT_X;
const RIGHT_H = (BUILDING_BOTTOM - WALL) / 3;

/** Where each checker's room is on the plan. */
const CHECK_ROOMS: Record<CheckerRole, { rect: Rect; door: Side }> = {
  qa: { rect: { x: ENG.x, y: BOTTOM_ROW_Y, w: BOTTOM_ROW_W, h: BUILDING_BOTTOM - BOTTOM_ROW_Y }, door: "top" },
  accessibility: { rect: { x: ENG.x + BOTTOM_ROW_W, y: BOTTOM_ROW_Y, w: BOTTOM_ROW_W, h: BUILDING_BOTTOM - BOTTOM_ROW_Y }, door: "top" },
  reviewer: { rect: { x: ENG.x + BOTTOM_ROW_W * 2, y: BOTTOM_ROW_Y, w: BOTTOM_ROW_W, h: BUILDING_BOTTOM - BOTTOM_ROW_Y }, door: "top" },
  security: { rect: { x: RIGHT_X, y: WALL, w: RIGHT_W, h: RIGHT_H }, door: "left" },
  performance: { rect: { x: RIGHT_X, y: WALL + RIGHT_H, w: RIGHT_W, h: RIGHT_H }, door: "left" },
};
const YOUR_DESK: Rect = { x: RIGHT_X, y: WALL + RIGHT_H * 2, w: RIGHT_W, h: RIGHT_H };

const COLS = 4;
const ROWS = 2;
const CUBE_H = 132;
const GAP = 14;
const ROW_GAP = 22;
/** A row's aisle runs this far below its desk bays: clear of the desks in front, room for a walker (about 46 units tall). */
export const AISLE_BELOW = 12;
/** One art pixel, in units. */
const ART = 3;

function seatAt(room: Rect, desk: Rect): Seat {
  // The head just clears the desk's front edge; the chair covers the legs.
  return { room, desk, seat: { cx: desk.x + desk.w / 2, cy: desk.y + 48 + 26, r: 18 } };
}

/** A doorway centred at `at` along a side. */
const door = (side: Side, at: number): Door => ({ side, from: at - DOOR / 2, to: at + DOOR / 2 });

/** The y of a room's walkway: just below its desk's chair. */
export const walkwayBelow = (seat: Seat) => seat.seat.cy + BELOW_CHAIR;

export function layoutOffice(workerCount: number, hired: readonly CheckerRole[] = []): OfficeLayout {
  const count = Math.max(0, Math.min(8, Math.floor(workerCount)));
  const prop = (kind: PropKind, room: RoomKind, x: number, y: number, scale = 1, flat = false): Prop => {
    const [w, h] = PROP_SIZE[kind];
    return { kind, room, scale, rect: { x, y, w: w * ART * scale, h: h * ART * scale }, ...(flat ? { flat } : {}) };
  };

  // The engineering floor. Top to bottom, each gap fits a walker: the whiteboard (right of the floor's name
  // plate), its aisle, two rows of four desks with an aisle below each, then the hand-in table.
  const whiteboard = { x: ENG.x + 214, y: WALL + 12, w: ENG.w - 274, h: 70 };
  const gridX = LANES[0] + 44;
  const gridW = LANES[1] - 44 - gridX;
  const cubeW = (gridW - GAP * (COLS - 1)) / COLS;
  const gridY = whiteboard.y + whiteboard.h + 34;
  const cell = (i: number): Rect => ({ x: gridX + (i % COLS) * (cubeW + GAP), y: gridY + Math.floor(i / COLS) * (CUBE_H + ROW_GAP), w: cubeW, h: CUBE_H });
  const desk = (r: Rect): Rect => ({ x: r.x + 12, y: r.y + 12, w: r.w - 24, h: DESK_H });
  const workers = Array.from({ length: count }, (_, i) => seatAt(cell(i), desk(cell(i))));
  // Every desk on the floor is drawn: the ones nobody sits at yet are marked empty.
  const vacant = Array.from({ length: ROWS * COLS - count }, (_, i) => cell(count + i));
  const lastAisle = cell(COLS).y + CUBE_H + AISLE_BELOW;
  const tray = { x: ENG.x + ENG.w / 2 - 33, y: lastAisle + 24, w: 66, h: 30 };

  // The lead's office: the desk at the top, a walkway below it to the door, a planning table on a rug.
  const lead = seatAt(LEAD, { x: LEAD.x + 18, y: LEAD.y + 70, w: LEAD.w - 36, h: DESK_H });
  const leadDoor = door("right", walkwayBelow(lead));

  // The lounge: the sofa, low enough that a sitter's name tag clears the room's plate; the walkway in front of it.
  const lounge = { x: LOUNGE.x + 30, y: LOUNGE.y + 138, w: 210, h: 42 };
  const loungeDoor = door("right", sofaWalkway(lounge));

  const checkRooms: CheckRoom[] = CHECKERS.map(({ role }) => {
    const { rect, door: side } = CHECK_ROOMS[role];
    if (side === "top") {
      // Door in the top wall at the right; the desk to its left, so nobody walks through it.
      const d = { x: rect.x + 18, y: rect.y + 70, w: rect.w - 18 - 96, h: DESK_H };
      const seat = seatAt(rect, d);
      return { role, room: rect, seat, hired: hired.includes(role), visit: { x: rect.x + rect.w - 36, y: seat.seat.cy + 8 } };
    }
    // Door in the left wall, level with the walkway below the desk; the room's prop stands right of the desk.
    const d = { x: rect.x + 96, y: rect.y + 70, w: 140, h: DESK_H };
    const seat = seatAt(rect, d);
    return { role, room: rect, seat, hired: hired.includes(role), visit: { x: rect.x + 54, y: seat.seat.cy + 8 } };
  });

  const checkDoor = (c: CheckRoom): Door =>
    CHECK_ROOMS[c.role].door === "top" ? door("top", c.visit.x) : door("left", walkwayBelow(c.seat));

  const rooms: Room[] = [
    { kind: "lead", rect: LEAD, doors: [leadDoor], floor: "wood" },
    { kind: "lounge", rect: LOUNGE, doors: [loungeDoor], floor: "wood" },
    // The engineering floor is open: two wide openings onto the corridor, at the ends of its walkways.
    { kind: "eng", rect: ENG, doors: [door("bottom", LANES[0]), door("bottom", LANES[1])], floor: "carpet" },
    ...checkRooms.map((c): Room => ({ kind: c.role, rect: c.room, doors: [checkDoor(c)], floor: c.role === "performance" ? "server" : c.role === "reviewer" ? "wood" : "tile" })),
    { kind: "you", rect: YOUR_DESK, doors: [door("left", YOUR_DESK.y + YOUR_DESK.h - 60)], floor: "wood" },
  ];

  const bottom = (r: Rect, h: number) => r.y + r.h - 12 - h;
  const props: Prop[] = [
    // The lead's office.
    prop("rug", "lead", LEAD.x + LEAD.w / 2 - 66, LEAD.y + LEAD.h - 110, 1, true),
    prop("table", "lead", LEAD.x + LEAD.w / 2 - 18, LEAD.y + LEAD.h - 90),
    prop("bookshelf", "lead", LEAD.x + 12, bottom(LEAD, 42)),
    prop("plant", "lead", LEAD.x + LEAD.w - 42, bottom(LEAD, 48)),
    // The lounge.
    prop("sofa", "lounge", lounge.x, lounge.y),
    prop("rug", "lounge", lounge.x - 12, lounge.y - 12, 1, true),
    prop("cooler", "lounge", LOUNGE.x + LOUNGE.w - 44, lounge.y),
    prop("pingpong", "lounge", LOUNGE.x + LOUNGE.w / 2 - 60, bottom(LOUNGE, 75) - 54),
    prop("bookshelf", "lounge", LOUNGE.x + 12, bottom(LOUNGE, 42)),
    prop("plant", "lounge", LOUNGE.x + LOUNGE.w - 42, bottom(LOUNGE, 48)),
    // The engineering floor: a plant in the top-right corner, past the whiteboard.
    prop("plant", "eng", whiteboard.x + whiteboard.w + 22, ENG.y + 12),
    // Each checker's room: its prop bottom-left in the rooms below the floor, beside the desk in the rooms on the right.
    ...checkRooms.map((c) => {
      const kind = ROOM_PROP[c.role];
      const [w, h] = PROP_SIZE[kind];
      if (CHECK_ROOMS[c.role].door === "top") return prop(kind, c.role, c.room.x + 12, bottom(c.room, h * ART * 2), 2);
      return prop(kind, c.role, c.room.x + c.room.w - 12 - w * ART * 2, c.seat.desk.y, 2);
    }),
  ];

  return {
    width: OFFICE_WIDTH,
    height: BUILDING_BOTTOM + EDGE + HUD_SPACE,
    rooms,
    lead,
    workers,
    vacant,
    checkRooms,
    whiteboard,
    tray,
    lounge,
    props,
    yours: { x: YOUR_DESK.x + 96, y: YOUR_DESK.y + 70, w: YOUR_DESK.w - 120, h: 150 },
    corridors: { c1x: C1.x + C1.w / 2, c2x: C2.x + C2.w / 2, h1y: H1.y + H1.h / 2, top: WALL, bottom: BUILDING_BOTTOM },
  };
}

/** The walkway in front of the sofa: clear of a sitter's feet. */
export const sofaWalkway = (sofa: Rect) => sofa.y + sofa.h + 58;

/** The engineering floor's walkway nearest to x. */
export function laneFor(x: number): number {
  return Math.abs(x - LANES[0]) <= Math.abs(x - LANES[1]) ? LANES[0] : LANES[1];
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function inside(inner: Rect, outer: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}
