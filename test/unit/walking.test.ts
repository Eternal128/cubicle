import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import type { TeamState } from "../../src/shared/types.js";
import { errandsBetween, homeFor, resolve } from "../../src/web/office/choreography.js";
import { layoutOffice, type Rect, type Room } from "../../src/web/office/layout.js";
import { length, places, pointAt, route, simplify, type Spot } from "../../src/web/office/paths.js";

const within = (pt: { x: number; y: number }, r: Rect) => pt.x > r.x && pt.x < r.x + r.w && pt.y > r.y && pt.y < r.y + r.h;

const ALL = ["qa", "security", "accessibility", "performance", "reviewer"] as const;

/** Is a point on a room's wall within one of its doorways? */
function inDoorway(pt: { x: number; y: number }, room: Room): boolean {
  const { x, y, w, h } = room.rect;
  return room.doors.some((d) => {
    const along = d.side === "top" || d.side === "bottom" ? pt.x : pt.y;
    const near = d.side === "top" ? Math.abs(pt.y - y) : d.side === "bottom" ? Math.abs(pt.y - (y + h)) : d.side === "left" ? Math.abs(pt.x - x) : Math.abs(pt.x - (x + w));
    return near <= 6 && along >= d.from && along <= d.to;
  });
}

describe("walking routes", () => {
  it.each([0, 2, 5, 8])("goes in and out of rooms only through doorways, through no other room, and across no desk (%i builders)", (n) => {
    const layout = layoutOffice(n, ALL);
    const p = places(layout);
    const spots: Spot[] = [p.leadDesk, p.leadVisit, p.tray, p.whiteboard, ...p.sofa, ...p.workerDesks, ...p.visit];
    const desks: Rect[] = [layout.lead.desk, ...layout.workers.map((s) => s.desk), ...layout.vacant.map((r) => ({ x: r.x + 12, y: r.y + 12, w: r.w - 24, h: 60 })), ...layout.checkRooms.map((c) => c.seat.desk)];
    const building: Rect = { x: 24, y: layout.corridors.top, w: layout.width - 48, h: layout.corridors.bottom - layout.corridors.top };
    for (const from of spots) {
      for (const to of spots) {
        const path = route(from, to, p);
        const total = length(path);
        let prev = pointAt(path, 0);
        for (let d = 4; d <= total + 4; d += 4) { // every 4 units: walls are 6 thick
          const pt = pointAt(path, Math.min(d, total));
          const where = `${from.room} (${from.x},${from.y}) → ${to.room} (${to.x},${to.y}) at ${pt.x},${pt.y}`;
          expect(within(pt, building), `outside the building: ${where}`).toBe(true);
          for (const room of layout.rooms) {
            const own = room.kind === from.room || room.kind === to.room;
            if (!own) expect(within(pt, room.rect), `through the ${room.kind} room: ${where}`).toBe(false);
            // Crossing a room's wall: only through a doorway.
            if (within(pt, room.rect) !== within(prev, room.rect)) expect(inDoorway(pt, room) || inDoorway(prev, room), `through the ${room.kind} wall: ${where}`).toBe(true);
          }
          for (const desk of desks) expect(within(pt, desk), `across a desk: ${where}`).toBe(false);
          prev = pt;
        }
      }
    }
  }, 60_000);

  it("meets on the room's walkway when both spots are in the same room", () => {
    const p = places(layoutOffice(8, ALL));
    const { c1x, c2x, h1y } = p.corridors;
    const onCorridor = (pt: { x: number; y: number }) => pt.x === c1x || pt.x === c2x || pt.y === h1y;
    expect(route(p.workerDesks[0]!, p.workerDesks[3]!, p).some(onCorridor)).toBe(false); // along the row's aisle
    expect(route(p.workerDesks[0]!, p.workerDesks[4]!, p).some(onCorridor)).toBe(false); // down the edge walkway to the next row
    expect(route(p.leadDesk, p.leadVisit, p).some(onCorridor)).toBe(false);
  });

  it("takes the corridors between rooms", () => {
    const p = places(layoutOffice(2, ALL));
    const { c1x, c2x, h1y } = p.corridors;
    // The lead to the performance lab: out on the left corridor, across the middle, up the right one.
    const path = route(p.leadDesk, p.workerDesks[2 + 3]!, p);
    expect(path).toEqual(expect.arrayContaining([{ x: c1x, y: h1y }, { x: c2x, y: h1y }]));
  });

  it("follows a path at a given distance", () => {
    const path = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    expect(length(path)).toBe(20);
    expect(pointAt(path, 15)).toEqual({ x: 10, y: 5 });
    expect(pointAt(path, 99)).toEqual({ x: 10, y: 10 });
    expect(simplify([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 9, y: 0 }])).toEqual([
      { x: 0, y: 0 },
      { x: 9, y: 0 },
    ]);
  });
});

describe("choreography", () => {
  const start = (): TeamState => ({ ...initialState("acme", 2, true), running: true });

  it("sends the lead to the whiteboard once for a batch of new tasks, then to the worker", () => {
    const before = start();
    const after = structuredClone(before);
    const t = (id: string, extra = {}) => ({ id, title: id, description: "", status: "backlog" as const, assigneeId: null, branch: null, prUrl: null, note: null, createdAt: 1, updatedAt: 1, ...extra });
    after.tasks = [t("a", { status: "assigned", assigneeId: "ada" }), t("b"), t("c")];
    expect(errandsBetween(before, after)).toEqual([
      { agentId: "lead", to: { kind: "whiteboard" }, dwellMs: 700 },
      { agentId: "lead", to: { kind: "visit", agentId: "ada" }, dwellMs: 1100 },
      { agentId: "lead", to: { kind: "whiteboard" }, dwellMs: 700 },
    ]);
  });

  it("sends a worker to the review tray when their PR opens, and to the lead with the news", () => {
    const before = start();
    before.tasks = [{ id: "a", title: "A", description: "", status: "in_progress", assigneeId: "ada", branch: "feat/a", prUrl: null, note: null, createdAt: 1, updatedAt: 1 }];
    const after = structuredClone(before);
    after.tasks[0]!.status = "review";
    after.messages = [{ id: "m1", from: "ada", to: "lead", text: "Opened PR #1", at: 2 }];
    expect(errandsBetween(before, after)).toEqual([
      { agentId: "ada", to: { kind: "tray" }, dwellMs: 900 },
      { agentId: "ada", to: { kind: "visit", agentId: "lead" }, dwellMs: 900 },
    ]);
  });

  it("sends a worker back to the review tray when feedback comes in", () => {
    const before = start();
    before.tasks = [{ id: "a", title: "A", description: "", status: "review", assigneeId: "ada", branch: "feat/a", prUrl: "https://github.com/o/r/pull/1", note: null, createdAt: 1, updatedAt: 1 }];
    const after = structuredClone(before);
    after.tasks[0]!.status = "in_progress";
    expect(errandsBetween(before, after)).toEqual([{ agentId: "ada", to: { kind: "tray" }, dwellMs: 1000 }]);
  });

  it("has a builder drop a built task at the review table, and QA pick it up there", () => {
    const before: TeamState = { ...initialState("acme", 1, true, undefined, { qa: { enabled: true, name: "Margaret" } }), running: true };
    before.tasks = [{ id: "a", title: "A", description: "", status: "in_progress", assigneeId: "ada", branch: "feat/a", prUrl: null, note: null, createdAt: 1, updatedAt: 1 }];
    const built = structuredClone(before);
    built.tasks[0]!.status = "checks";
    built.tasks[0]!.checks = [{ gate: "qa", status: "running" }];
    expect(errandsBetween(before, built)).toEqual([
      { agentId: "ada", to: { kind: "tray" }, dwellMs: 900 },
      { agentId: "margaret", to: { kind: "tray" }, dwellMs: 1000 },
    ]);
    const failed = structuredClone(built);
    failed.tasks[0]!.status = "in_progress";
    failed.tasks[0]!.checks = [{ gate: "qa", status: "failed" }];
    expect(errandsBetween(built, failed)).toEqual([{ agentId: "ada", to: { kind: "tray" }, dwellMs: 1000 }]);
  });

  it("doesn't walk anyone over for messages to or from the human", () => {
    const before = start();
    const after = structuredClone(before);
    after.messages = [
      { id: "m1", from: "human", to: "lead", text: "hi", at: 1 },
      { id: "m2", from: "lead", to: "human", text: "hello", at: 2 },
    ];
    expect(errandsBetween(before, after)).toEqual([]);
  });

  it("keeps checkers in their own rooms when they're free; only builders take the sofa", () => {
    const state: TeamState = { ...initialState("acme", 2, true, undefined, { reviewer: { enabled: true, name: "Edsger" } }), running: true };
    const edsger = state.agents.find((a) => a.role === "reviewer")!;
    expect(homeFor({ ...edsger, status: "idle" }, state)).toEqual({ kind: "desk" });
  });

  it("puts free workers on the sofa and busy ones at their desk", () => {
    const state = start();
    const ada = state.agents[1]!;
    expect(homeFor({ ...ada, status: "idle" }, state)).toEqual({ kind: "sofa", index: 0 });
    expect(homeFor({ ...ada, status: "working", taskId: "t1" }, state)).toEqual({ kind: "desk" });
    expect(homeFor(state.agents[0]!, state)).toEqual({ kind: "desk" });
    expect(homeFor({ ...ada, status: "idle" }, { ...state, running: false })).toEqual({ kind: "desk" });
  });

  it("resolves every place to a spot", () => {
    const state = start();
    const p = places(layoutOffice(2));
    for (const place of [{ kind: "desk" }, { kind: "tray" }, { kind: "whiteboard" }, { kind: "sofa", index: 1 }, { kind: "visit", agentId: "linus" }, { kind: "visit", agentId: "lead" }] as const) {
      expect(resolve(place, "ada", state, p)).not.toBeNull();
    }
  });
});
