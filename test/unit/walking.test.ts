import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import type { TeamState } from "../../src/shared/types.js";
import { errandsBetween, homeFor, resolve } from "../../src/web/office/choreography.js";
import { layoutOffice, type Rect } from "../../src/web/office/layout.js";
import { length, places, pointAt, route, simplify, type Spot } from "../../src/web/office/paths.js";

const within = (pt: { x: number; y: number }, r: Rect) => pt.x > r.x && pt.x < r.x + r.w && pt.y > r.y && pt.y < r.y + r.h;

describe("walking routes", () => {
  it.each([1, 2, 4, 5, 8])("never walks through a wall (%i workers)", (n) => {
    const layout = layoutOffice(n);
    const p = places(layout);
    const named: [Spot, Rect | null][] = [
      [p.leadDesk, layout.lead.room],
      [p.leadVisit, layout.lead.room],
      [p.tray, null],
      [p.whiteboard, null],
      ...p.sofa.map((s): [Spot, Rect | null] => [s, layout.lounge]),
      ...p.workerDesks.map((s, i): [Spot, Rect | null] => [s, layout.workers[i]!.room]),
      ...p.visit.map((s, i): [Spot, Rect | null] => [s, layout.workers[i]!.room]),
    ];
    const obstacles = [layout.lead.room, ...layout.workers.map((w) => w.room), ...layout.vacant, layout.whiteboard, layout.tray, layout.lounge];

    for (const [from, fromRoom] of named) {
      for (const [to, toRoom] of named) {
        const path = route(from, to, p);
        const total = length(path);
        for (let d = 0; d <= total; d += 4) {
          const pt = pointAt(path, d);
          for (const room of obstacles) {
            if (room === fromRoom || room === toRoom) continue;
            expect(within(pt, room), `${JSON.stringify(from)} → ${JSON.stringify(to)} crosses a room at ${pt.x},${pt.y}`).toBe(false);
          }
        }
      }
    }
  });

  it.each([2, 6])("walks in and out of the checkers' rooms through their doors, and through no other room (%i builders)", (n) => {
    const layout = layoutOffice(n, ["qa", "security", "accessibility", "performance", "reviewer"]);
    const p = places(layout);
    const rooms = layout.checkRooms;
    const builders = layout.workers.length;
    const named: [Spot, number | null][] = [
      [p.tray, null],
      [p.whiteboard, null],
      [p.leadDesk, null],
      ...p.workerDesks.map((s, i): [Spot, number | null] => [s, i >= builders ? i - builders : null]),
      ...p.visit.map((s, i): [Spot, number | null] => [s, i >= builders ? i - builders : null]),
    ];
    const blocking = [...layout.workers.map((w) => w.room), ...layout.vacant, layout.whiteboard, layout.tray, layout.lounge];
    for (const [from, fromRoom] of named) {
      for (const [to, toRoom] of named) {
        const path = route(from, to, p);
        const total = length(path);
        for (let d = 0; d <= total; d += 3) {
          const pt = pointAt(path, d);
          for (const r of blocking) {
            const own = layout.workers.some((w, i) => w.room === r && (p.workerDesks[i] === from || p.workerDesks[i] === to || p.visit[i] === from || p.visit[i] === to));
            if (!own) expect(within(pt, r), `crosses a builder's desk or a prop at ${pt.x},${pt.y}`).toBe(false);
          }
          rooms.forEach(({ room, doorX }, i) => {
            if (!within(pt, room)) return;
            // Inside a checker's room only when it's where the walk starts or ends...
            expect(i === fromRoom || i === toRoom, `walks through the ${rooms[i]!.role} room at ${pt.x},${pt.y}`).toBe(true);
            // ...and across its top wall only through the doorway.
            if (pt.y < room.y + 6) expect(Math.abs(pt.x - doorX)).toBeLessThan(18);
          });
        }
      }
    }
  });

  it("leaves the lead's room through the door", () => {
    const layout = layoutOffice(2);
    const p = places(layout);
    const path = route(p.leadDesk, p.workerDesks[0]!, p);
    // Some straight stretch runs along the door's line, across the doorway.
    const crossesDoor = path.slice(1).some((b, i) => {
      const a = path[i]!;
      return a.y === p.door.y && b.y === p.door.y && Math.min(a.x, b.x) <= p.door.x && Math.max(a.x, b.x) >= p.door.x;
    });
    expect(crossesDoor).toBe(true);
  });

  it("walks straight along a shared aisle", () => {
    const p = places(layoutOffice(4));
    const path = route(p.workerDesks[0]!, p.workerDesks[3]!, p);
    expect(path.some((pt) => pt.x === p.corridorX)).toBe(false);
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
