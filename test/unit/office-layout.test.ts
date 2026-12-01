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
    expect(layoutOffice(9).height).toBeGreaterThan(layoutOffice(8).height); // 8 builders + QA: a third row
    expect(layoutOffice(99).workers).toHaveLength(12);
    expect(layoutOffice(-3).workers).toHaveLength(0);
  });
});
