// The floor plan from the big-office prototype: rooms on the floor, clear of
// the corridors and of each other, every doorway onto a corridor.
import { describe, expect, it } from "vitest";
import { inside, layoutOffice, overlaps, type Rect } from "../../src/web/office/layout.js";
import { plateWidth } from "../../src/web/office/Rooms.js";
import { CHECKERS } from "../../src/shared/checkers.js";

const ALL = ["qa", "security", "accessibility", "performance", "reviewer"] as const;

describe("the floor plan", () => {
  it.each([0, 2, 5, 8])("puts every room on the floor, clear of the corridors and each other (%i builders)", (n) => {
    const layout = layoutOffice(n, ALL);
    const { c1x, c2x, h1y, top, bottom } = layout.corridors;
    const floor: Rect = { x: 0, y: 0, w: layout.width, h: layout.height };
    const corridors: Rect[] = [
      { x: c1x - 20, y: top, w: 40, h: bottom - top },
      { x: c2x - 20, y: top, w: 40, h: bottom - top },
      { x: c1x, y: h1y - 20, w: c2x - c1x, h: 40 },
    ];
    const rooms = layout.rooms.map((r) => r.rect);
    for (const r of rooms) {
      expect(inside(r, floor)).toBe(true);
      for (const c of corridors) expect(overlaps(r, c)).toBe(false);
    }
    for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) expect(overlaps(rooms[i]!, rooms[j]!)).toBe(false);
    expect(layout.rooms.map((r) => r.kind).sort()).toEqual(["accessibility", "eng", "lead", "lounge", "performance", "qa", "reviewer", "security", "you"]);
  });

  it("opens every doorway onto a corridor", () => {
    const { rooms, corridors } = layoutOffice(4, ALL);
    for (const room of rooms) {
      for (const d of room.doors) {
        const { x, y, w, h } = room.rect;
        const mid = (d.from + d.to) / 2;
        // Just outside the doorway, a person is in a corridor.
        const out = d.side === "top" ? { x: mid, y: y - 10 } : d.side === "bottom" ? { x: mid, y: y + h + 10 } : d.side === "left" ? { x: x - 10, y: mid } : { x: x + w + 10, y: mid };
        const onCorridor = Math.abs(out.x - corridors.c1x) < 30 || Math.abs(out.x - corridors.c2x) < 30 || Math.abs(out.y - corridors.h1y) < 30;
        expect(onCorridor, `${room.kind}'s ${d.side} door`).toBe(true);
        expect(d.to - d.from).toBeGreaterThanOrEqual(60); // wide enough for one person
      }
    }
  });

  it("keeps every desk, the whiteboard and the hand-in table in their rooms", () => {
    const layout = layoutOffice(8, ALL);
    const room = (kind: string) => layout.rooms.find((r) => r.kind === kind)!.rect;
    for (const seat of [layout.lead, ...layout.workers, ...layout.checkRooms.map((c) => c.seat)]) {
      expect(inside(seat.desk, seat.room)).toBe(true);
      expect(seat.seat.cy - 26).toBeGreaterThan(seat.desk.y); // the person sits below the desk...
      expect(seat.seat.cy + 40).toBeLessThan(seat.room.y + seat.room.h); // ...and inside the room
    }
    for (const r of [...layout.workers.map((s) => s.room), ...layout.vacant, layout.whiteboard, layout.tray]) expect(inside(r, room("eng"))).toBe(true);
    expect(inside(layout.lounge, room("lounge"))).toBe(true);
    expect(inside(layout.yours, room("you"))).toBe(true);
    const bays = [...layout.workers.map((s) => s.room), ...layout.vacant, layout.whiteboard, layout.tray];
    for (let i = 0; i < bays.length; i++) for (let j = i + 1; j < bays.length; j++) expect(overlaps(bays[i]!, bays[j]!)).toBe(false);
  });

  it("fills the floor's two rows with desks, empty ones marked, and clamps silly sizes", () => {
    expect(layoutOffice(2).workers).toHaveLength(2);
    expect(layoutOffice(2).vacant).toHaveLength(6);
    expect(layoutOffice(8).vacant).toHaveLength(0);
    expect(layoutOffice(99).workers).toHaveLength(8);
    expect(layoutOffice(-3).workers).toHaveLength(0);
    expect(layoutOffice(2).height).toBe(layoutOffice(8).height); // the plan doesn't change size
  });

  it("has a room for every checker, hired or not, in check order", () => {
    const layout = layoutOffice(2, ["qa", "reviewer"]);
    expect(layout.checkRooms.map((c) => [c.role, c.hired])).toEqual([
      ["qa", true],
      ["security", false],
      ["accessibility", false],
      ["performance", false],
      ["reviewer", true],
    ]);
  });

  it("keeps furniture inside its room, and nothing solid overlapping", () => {
    const layout = layoutOffice(8, ALL);
    for (const prop of layout.props) {
      const room = layout.rooms.find((r) => r.kind === prop.room)!;
      expect(inside(prop.rect, room.rect), `${prop.kind} in ${prop.room}`).toBe(true);
    }
    const solid = [...layout.props.filter((p) => !p.flat).map((p) => p.rect), ...layout.checkRooms.map((c) => c.seat.desk), layout.lead.desk, layout.whiteboard, layout.tray];
    for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) expect(overlaps(solid[i]!, solid[j]!), `${i} and ${j}`).toBe(false);
  });

  it("keeps every name plate inside its room and clear of a doorway in its top wall", () => {
    for (const room of layoutOffice(4, ALL).rooms) {
      const w = plateWidth(room);
      expect(14 + w).toBeLessThanOrEqual(room.rect.w - 10);
      const top = room.doors.find((d) => d.side === "top");
      if (top) expect(room.rect.x + 14 + w).toBeLessThanOrEqual(top.from - 10);
    }
  });

  it("fits every checker room's name and line on its plate without cutting them", () => {
    const layout = layoutOffice(4, ALL);
    for (const c of CHECKERS) {
      const room = layout.rooms.find((r) => r.kind === c.role)!;
      const inner = plateWidth(room) - 26;
      expect(c.room.length * 9.6, `${c.room}`).toBeLessThanOrEqual(inner);
      expect(Math.max(c.plate.length, "Not hired yet".length) * 6.7, `${c.plate}`).toBeLessThanOrEqual(inner);
    }
  });
});
