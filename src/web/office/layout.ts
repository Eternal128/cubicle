// Office geometry: where every room, cubicle and prop goes, as a pure
// function of team size. The SVG components only draw what this returns,
// so the layout is unit-tested on its own (no overlaps, everything on the
// floor) and stays the same in both themes.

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

export interface OfficeLayout {
  width: number;
  height: number;
  lead: Seat;
  workers: Seat[];
  /** Empty cubicles that complete the last row, so a small team doesn't leave the floor bare. */
  vacant: Rect[];
  whiteboard: Rect;
  tray: Rect;
  lounge: Rect;
}

export const OFFICE_WIDTH = 1000;
const PAD = 24;
/** The top wall, tall enough for windows. */
export const WALL = 36;
const GAP = 14;
const COLS = 4;
const CUBE_H = 140;
/** Walkways are wide enough for a person (an avatar is about 42 units across). */
export const WALKWAY = 50;
const LEAD = { x: PAD, y: WALL + 22, w: 270, h: 214 };
const GRID_X = LEAD.x + LEAD.w + WALKWAY;
const GRID_Y = WALL + 18 + 76 + WALKWAY;
const ROW_GAP = WALKWAY;

/** Desk height in office units (20 art pixels: top, front edge, legs). */
export const DESK_H = 60;

function seatIn(room: Rect, inset: number): Seat {
  const desk = { x: room.x + inset, y: room.y + inset, w: room.w - inset * 2, h: DESK_H };
  // The head just clears the desk's front edge; the chair covers the legs.
  const cy = desk.y + 48 + 26;
  return { room, desk, seat: { cx: room.x + room.w / 2, cy, r: 18 } };
}

export function layoutOffice(workerCount: number): OfficeLayout {
  // Up to 8 builders plus a QA tester and a reviewer: a third row of desks when needed.
  const count = Math.max(0, Math.min(12, Math.floor(workerCount)));
  const rows = Math.max(1, Math.ceil(count / COLS));
  const gridW = OFFICE_WIDTH - PAD - GRID_X;
  const cubeW = (gridW - GAP * (COLS - 1)) / COLS;
  const cell = (i: number): Rect => ({
    x: GRID_X + (i % COLS) * (cubeW + GAP),
    y: GRID_Y + Math.floor(i / COLS) * (CUBE_H + ROW_GAP),
    w: cubeW,
    h: CUBE_H,
  });

  const workers: Seat[] = Array.from({ length: count }, (_, i) => seatIn(cell(i), 12));
  const vacant = Array.from({ length: rows * COLS - count }, (_, i) => cell(count + i));

  const gridBottom = GRID_Y + rows * CUBE_H + (rows - 1) * ROW_GAP;
  const tray = { x: PAD, y: LEAD.y + LEAD.h + WALKWAY, w: 124, h: 84 };
  const lounge = { x: tray.x + tray.w + 14, y: tray.y, w: LEAD.w - tray.w - 14, h: 84 };
  const height = Math.max(gridBottom + WALKWAY, lounge.y + lounge.h + PAD);

  return {
    width: OFFICE_WIDTH,
    height,
    lead: seatIn(LEAD, 18),
    workers,
    vacant,
    whiteboard: { x: GRID_X, y: WALL + 18, w: gridW, h: 76 },
    tray,
    lounge,
  };
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function inside(inner: Rect, outer: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}
