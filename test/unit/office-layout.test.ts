import { describe, expect, it } from "vitest";
import { inside, layoutOffice, overlaps, type Rect } from "../../src/web/office/layout.js";

describe("office layout", () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])("fits %i workers on the floor without overlaps", (n) => {
    const layout = layoutOffice(n);
    const floor: Rect = { x: 0, y: 0, w: layout.width, h: layout.height };
    const rooms = [layout.lead.room, ...layout.workers.map((s) => s.room), ...layout.vacant];
    const props = [layout.whiteboard, layout.tray, layout.lounge];

    expect(layout.workers).toHaveLength(n);
    const all = [...rooms, ...props];
    for (const r of all) expect(inside(r, floor)).toBe(true);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(overlaps(all[i]!, all[j]!)).toBe(false);
  });

  it("completes the last row with empty desks", () => {
    expect(layoutOffice(2).vacant).toHaveLength(2);
    expect(layoutOffice(4).vacant).toHaveLength(0);
    expect(layoutOffice(5).vacant).toHaveLength(3);
  });

  it("keeps every seat's parts inside its room", () => {
    const layout = layoutOffice(8);
    for (const seat of [layout.lead, ...layout.workers]) {
      expect(inside(seat.desk, seat.room)).toBe(true);
      // The person sits below the desk and inside the room.
      expect(seat.seat.cy - 26).toBeGreaterThan(seat.desk.y);
      expect(seat.seat.cy + 40).toBeLessThan(seat.room.y + seat.room.h);
    }
  });

  it("grows taller for a second row and clamps silly sizes", () => {
    expect(layoutOffice(5).height).toBeGreaterThan(layoutOffice(4).height);
    expect(layoutOffice(99).workers).toHaveLength(8); // checkers have rooms of their own, so builders stop at two rows
    expect(layoutOffice(-3).workers).toHaveLength(0);
  });

});

describe("the checks wing", () => {
  const ALL = ["qa", "security", "accessibility", "performance", "reviewer"] as const;

  it.each([0, 2, 5, 8])("gives every checker a room below everything else, without overlaps (%i builders)", (n) => {
    const layout = layoutOffice(n, ALL);
    const floor: Rect = { x: 0, y: 0, w: layout.width, h: layout.height };
    expect(layout.checkRooms.map((r) => r.role)).toEqual([...ALL]);
    const others = [layout.lead.room, ...layout.workers.map((s) => s.room), ...layout.vacant, layout.whiteboard, layout.tray, layout.lounge];
    const lowest = Math.max(...others.map((r) => r.y + r.h));
    for (const { room, seat, doorX } of layout.checkRooms) {
      expect(inside(room, floor)).toBe(true);
      expect(room.y).toBeGreaterThanOrEqual(lowest + 50); // an aisle the width of a walkway above the wing
      for (const r of others) expect(overlaps(room, r)).toBe(false);
      expect(inside(seat.desk, room)).toBe(true);
      // The door is over the walkway beside the desk, so nobody walks through the desk.
      expect(doorX).toBeGreaterThan(seat.desk.x + seat.desk.w + 10);
      expect(doorX).toBeLessThan(room.x + room.w - 10);
      expect(seat.seat.cy + 40).toBeLessThan(room.y + room.h);
    }
    const rooms = layout.checkRooms.map((r) => r.room);
    for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) expect(overlaps(rooms[i]!, rooms[j]!)).toBe(false);
  });

  it("has rooms only for who's hired, in check order, and no wing for nobody", () => {
    expect(layoutOffice(2, ["qa", "reviewer"]).checkRooms.map((r) => r.role)).toEqual(["qa", "reviewer"]);
    expect(layoutOffice(2, []).checkRooms).toEqual([]);
    expect(layoutOffice(2, ALL).height).toBeGreaterThan(layoutOffice(2).height);
  });
});
