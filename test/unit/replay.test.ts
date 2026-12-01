import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import type { HistoryEvent, Task } from "../../src/shared/types.js";
import { CHECKPOINT_EVERY, clockAt, duration, MAX_GAP_MS, ReplayCursor, startingState, timeline } from "../../src/web/data/replay.js";

const T0 = 1_700_000_000_000;
const task = (status: Task["status"]): Task => ({ id: "t1", title: "Add search", description: "", status, assigneeId: "ada", branch: "feat/search", prUrl: null, note: null, createdAt: T0, updatedAt: T0 });

function recorded(): HistoryEvent[] {
  return [
    { at: T0, type: "message", message: { id: "m1", from: "human", to: "lead", text: "Add search", at: T0 } },
    { at: T0 + 2_000, type: "task", task: task("in_progress") },
    // An hour of quiet: plays as MAX_GAP_MS.
    { at: T0 + 2_000 + 60 * 60_000, type: "task", task: task("review") },
    { at: T0 + 3_000 + 60 * 60_000, type: "log", entry: { id: "l1", agentId: "ada", kind: "text", text: "PR's up", at: T0 + 3_000 + 60 * 60_000 } },
  ];
}

describe("replay", () => {
  const live = initialState("shop", 2, false);
  live.agents = live.agents.map((a) => ({ ...a, status: "working", costUsd: 3, turns: 9, taskId: "t1" }));
  live.tasks = [task("done")];

  it("starts from an empty office with the same people", () => {
    const base = startingState(live);
    expect(base.agents.map((a) => a.name)).toEqual(live.agents.map((a) => a.name));
    expect(base.agents.every((a) => a.status === "off" && a.costUsd === 0 && a.taskId === null)).toBe(true);
    expect([base.tasks, base.messages, base.log, base.actionItems]).toEqual([[], [], [], []]);
  });

  it("squeezes quiet stretches so a long session plays quickly", () => {
    const t = timeline(startingState(live), recorded());
    expect(t.marks).toEqual([0, 2_000, 2_000 + MAX_GAP_MS, 3_000 + MAX_GAP_MS]);
    expect(t.length).toBe(3_000 + MAX_GAP_MS);
  });

  it("shows the team as it was at any point, forwards and back", () => {
    const t = timeline(startingState(live), recorded());
    const cursor = new ReplayCursor(t);
    expect(cursor.at(0).messages.map((m) => m.text)).toEqual(["Add search"]);
    expect(cursor.at(0).tasks).toEqual([]);
    expect(cursor.at(2_500).tasks[0]!.status).toBe("in_progress");
    expect(cursor.at(t.length).tasks[0]!.status).toBe("review");
    expect(cursor.at(t.length).log.map((l) => l.text)).toEqual(["PR's up"]);
    // Back to the start: the task isn't there yet.
    expect(cursor.at(1_000).tasks).toEqual([]);
    expect(cursor.at(2_000).tasks[0]!.status).toBe("in_progress");
  });

  it("plays events in the order they happened, even if recorded out of order", () => {
    const shuffled = [...recorded()].reverse();
    const t = timeline(startingState(live), shuffled);
    expect(t.events.map((e) => e.at)).toEqual(recorded().map((e) => e.at));
  });

  it("tells the real time at each point, skipping over the squeezed quiet", () => {
    const t = timeline(startingState(live), recorded());
    expect(clockAt(t, 0)).toBe(T0);
    expect(clockAt(t, 1_000)).toBe(T0 + 1_000);
    expect(clockAt(t, 2_000 + MAX_GAP_MS)).toBe(T0 + 2_000 + 60 * 60_000);
    expect(clockAt(timeline(startingState(live), []), 0)).toBe(0);
  });

  it("writes lengths the way a player does", () => {
    expect(duration(0)).toBe("0:00");
    expect(duration(65_000)).toBe("1:05");
    expect(duration(3_729_000)).toBe("1:02:09");
  });

  it("seeks back from a saved state and lands on exactly the same team", () => {
    const many: HistoryEvent[] = Array.from({ length: CHECKPOINT_EVERY * 3 + 7 }, (_, i) => ({
      at: T0 + i * 1000,
      type: "message",
      message: { id: `m${i}`, from: "human", to: "lead", text: `Message ${i}`, at: T0 + i * 1000 },
    }));
    const t = timeline(startingState(live), many);
    const fresh = (ms: number) => new ReplayCursor(t).at(ms);
    const cursor = new ReplayCursor(t);
    cursor.at(t.length); // to the end
    for (const ms of [t.marks[600]!, t.marks[251]!, t.marks[3]!, 0]) expect(cursor.at(ms)).toEqual(fresh(ms));
  });
});

