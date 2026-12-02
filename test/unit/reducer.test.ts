import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import type { ServerEvent, TeamState } from "../../src/shared/types.js";
import { applyEvent, openQuestions, totalCost } from "../../src/web/data/reducer.js";

const base = (): TeamState => initialState("acme", 2, true);
const run = (events: ServerEvent[], start: TeamState | null = base()) => events.reduce(applyEvent, start);

describe("UI state reducer", () => {
  it("ignores events until the first snapshot", () => {
    expect(applyEvent(null, { type: "team", running: true })).toBeNull();
    expect(applyEvent(null, { type: "snapshot", state: base() })?.repoName).toBe("acme");
  });

  it("upserts agents in place without mutating the old state", () => {
    const state = base();
    const ada = { ...state.agents[1]!, status: "working" as const, activity: "Editing a.ts" };
    const next = run([{ type: "agent", agent: ada }], state)!;
    expect(next.agents).toHaveLength(3);
    expect(next.agents[1]).toMatchObject({ status: "working", activity: "Editing a.ts" });
    expect(state.agents[1]!.status).toBe("off");
  });

  it("never duplicates a message delivered twice", () => {
    const message = { id: "m1", from: "human", to: "lead", text: "hi", at: 1 };
    const next = run([
      { type: "message", message },
      { type: "message", message },
    ])!;
    expect(next.messages).toHaveLength(1);
  });

  it("takes a dropped task off the board", () => {
    const task = { id: "t1", title: "Add a dark mode toggle", description: "", status: "spec_ready" as const, assigneeId: null, branch: null, prUrl: null, note: null, createdAt: 1, updatedAt: 1 };
    const other = { ...task, id: "t2", title: "Add cart tests" };
    const next = run([{ type: "task", task }, { type: "task", task: other }, { type: "task_removed", taskId: "t1" }])!;
    expect(next.tasks.map((t) => t.id)).toEqual(["t2"]);
  });

  it("caps the log at 500 entries, dropping the oldest", () => {
    const events: ServerEvent[] = Array.from({ length: 520 }, (_, i) => ({
      type: "log",
      entry: { id: `l${i}`, agentId: "ada", kind: "tool", text: `${i}`, at: i },
    }));
    const next = run(events)!;
    expect(next.log).toHaveLength(500);
    expect(next.log[0]!.text).toBe("20");
  });

  it("totals spend and finds open questions", () => {
    const state = base();
    state.agents[0]!.costUsd = 0.25;
    state.agents[1]!.costUsd = 0.5;
    state.actionItems = [
      { id: "a1", agentId: "ada", question: "?", answer: null, at: 1 },
      { id: "a2", agentId: "ada", question: "?", answer: "yes", at: 2 },
    ];
    expect(totalCost(state)).toBe(0.75);
    expect(openQuestions(state).map((i) => i.id)).toEqual(["a1"]);
  });
});
