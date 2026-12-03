import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import type { TeamState } from "../../src/shared/types.js";
import { errandsBetween, homeFor, resolve } from "../../src/web/office/choreography.js";
import { layoutOffice, overlaps, type Rect, type Room } from "../../src/web/office/layout.js";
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
  it.each([0, 2, 5, 8])("goes in and out of rooms only through doorways, through no other room, and never over furniture (%i builders)", (n) => {
    const layout = layoutOffice(n, ALL);
    const p = places(layout);
    const spots: Spot[] = [p.leadDesk, p.leadVisit, p.tray, p.whiteboard, ...p.sofa, ...p.workerDesks, ...p.visit];
    // Everything solid: every desk (empty or not), the whiteboard, the hand-in table, and every piece of furniture but rugs.
    const solid: Rect[] = [
      layout.lead.desk,
      ...layout.workers.map((s) => s.desk),
      ...layout.vacant.map((r) => ({ x: r.x + 12, y: r.y + 12, w: r.w - 24, h: 60 })),
      ...layout.checkRooms.map((c) => c.seat.desk),
      layout.whiteboard,
      layout.tray,
      ...layout.props.filter((x) => !x.flat).map((x) => x.rect),
    ];
    // Every chair, and whoever sits in it: a walk's centre line never goes through one.
    const seatAt = (cx: number, cy: number): Rect => ({ x: cx - 21, y: cy - 10, w: 42, h: 55 });
    const chairs: Rect[] = [
      layout.lead,
      ...layout.workers,
      ...layout.checkRooms.map((c) => c.seat),
    ].map((s) => seatAt(s.seat.cx, s.seat.cy));
    chairs.push(...layout.vacant.map((r) => seatAt(r.x + r.w / 2, r.y + 12 + 74)));
    const building: Rect = { x: 24, y: layout.corridors.top, w: layout.width - 48, h: layout.corridors.bottom - layout.corridors.top };
    // A walker's sprite around the point it stands on (an avatar is about 36 wide; head 26 above, feet 22 below).
    const sprite = (pt: { x: number; y: number }): Rect => ({ x: pt.x - 16, y: pt.y - 24, w: 32, h: 46 });
    for (const from of spots) {
      for (const to of spots) {
        const path = route(from, to, p);
        const total = length(path);
        // The first step (getting up) and the last (sitting down, or stepping up beside a desk) may touch the furniture they're at.
        // (At most 80 units: the longest real one is the 76 from the sofa to its walkway.)
        const getUp = Math.min(80, length(path.slice(0, 2)));
        const sitDown = Math.min(80, length(path.slice(-2)));
        let prev = pointAt(path, 0);
        for (let d = 4; d <= total + 4; d += 4) {
          const at = Math.min(d, total);
          const pt = pointAt(path, at);
          const where = `${from.room} (${from.x},${from.y}) → ${to.room} (${to.x},${to.y}) at ${pt.x},${pt.y}`;
          expect(within(pt, building), `outside the building: ${where}`).toBe(true);
          for (const room of layout.rooms) {
            const own = room.kind === from.room || room.kind === to.room;
            if (!own) expect(within(pt, room.rect), `through the ${room.kind} room: ${where}`).toBe(false);
            if (within(pt, room.rect) !== within(prev, room.rect)) expect(inDoorway(pt, room) || inDoorway(prev, room), `through the ${room.kind} wall: ${where}`).toBe(true);
          }
          // Everywhere else, the whole sprite clears everything solid.
          if (at > getUp && at < total - sitDown) {
            for (const r of solid) expect(overlaps(sprite(pt), r), `over furniture at ${JSON.stringify(r)}: ${where}`).toBe(false);
            for (const c of chairs) expect(within(pt, c), `through a chair at ${JSON.stringify(c)}: ${where}`).toBe(false);
          }
          prev = pt;
        }
      }
    }
  }, 120_000);

  it("meets on the room's walkway when both spots are in the same room", () => {
    const p = places(layoutOffice(8, ALL));
    const { c1x, c2x, h1y } = p.corridors;
    const onCorridor = (pt: { x: number; y: number }) => pt.x === c1x || pt.x === c2x || pt.y === h1y;
    const layout = layoutOffice(8, ALL);
    const aisle = layout.workers[0]!.room.y + layout.workers[0]!.room.h + 12;
    const along = route(p.workerDesks[0]!, p.workerDesks[3]!, p);
    expect(along.some(onCorridor)).toBe(false);
    expect(along.length).toBeGreaterThan(2);
    expect(along.slice(1, -1).every((pt) => pt.y === aisle)).toBe(true); // along the row's aisle, not past the seats
    expect(route(p.workerDesks[0]!, p.workerDesks[4]!, p).some(onCorridor)).toBe(false); // down the edge walkway to the next row
    expect(route(p.workerDesks[6]!, p.tray, p).some(onCorridor)).toBe(false); // to the hand-in table without leaving the floor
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

  it("keeps people in their seats: nobody gets up when someone else leaves, and nobody shares while a seat is empty", () => {
    const big = { ...start(), agents: initialState("acme", 8, false).agents.map((a) => ({ ...a, status: "idle" as const })) };
    const workers = big.agents.filter((a) => a.role === "worker");
    const seat = (w: (typeof workers)[number], state: typeof big) => (homeFor(w, state) as { index: number }).index;
    const busy = (ids: string[]) => ({ ...big, agents: big.agents.map((a) => (ids.includes(a.id) ? { ...a, status: "working" as const, taskId: "t" } : a)) });

    // Ada, Linus and Grace on the sofa; Ada gets a task: Linus and Grace stay put.
    const three = busy(workers.slice(3).map((w) => w.id));
    const before = [1, 2].map((i) => seat(workers[i]!, three));
    const adaBusy = busy([workers[0]!.id, ...workers.slice(3).map((w) => w.id)]);
    expect([1, 2].map((i) => seat(workers[i]!, adaBusy))).toEqual(before);

    // Two free whose own seat is the same: the second takes the empty one.
    const two = busy(workers.filter((_, i) => i !== 0 && i !== 3).map((w) => w.id));
    expect([seat(workers[0]!, two), seat(workers[3]!, two)]).toEqual([0, 1]);

    // Everyone free: three seats, shared beyond that (their names share one row).
    expect(workers.map((w) => seat(w, big))).toEqual([0, 1, 2, 0, 1, 2, 0, 1]);
    expect(places(layoutOffice(8)).sofa).toHaveLength(3);
  });

  it("resolves every place to a spot", () => {
    const state = start();
    const p = places(layoutOffice(2));
    for (const place of [{ kind: "desk" }, { kind: "tray" }, { kind: "whiteboard" }, { kind: "sofa", index: 1 }, { kind: "visit", agentId: "linus" }, { kind: "visit", agentId: "lead" }] as const) {
      expect(resolve(place, "ada", state, p)).not.toBeNull();
    }
  });
});
