import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import type { Task, TeamState } from "../../src/shared/types.js";
import { AWAY_MS, awayFor, debrief, firstLine, visitOf, worthShowing } from "../../src/web/data/debrief.js";

const LEFT = 1_000_000;
const BACK = LEFT + 2 * 60 * 60_000 + 14 * 60_000;

const task = (id: string, status: Task["status"], updatedAt: number, extra: Partial<Task> = {}): Task => ({
  id,
  title: `Task ${id}`,
  description: "",
  status,
  assigneeId: "ada",
  branch: `feat/${id}`,
  prUrl: `https://github.com/you/shop/pull/${id.slice(-1)}`,
  note: null,
  createdAt: 1,
  updatedAt,
  ...extra,
});

function team(): TeamState {
  return initialState("shop", 2, false);
}

/** The state when you left, and after: Ada worked, Linus didn't, the lead wrapped up. */
function away(): { before: TeamState; after: TeamState } {
  const before = team();
  before.agents = before.agents.map((a) => (a.id === "ada" ? { ...a, costUsd: 1, turns: 4 } : a));
  before.tasks = [task("t1", "review", LEFT - 5000), task("t2", "in_progress", LEFT - 5000), task("t3", "done", LEFT - 9000), task("t4", "review", LEFT - 1000)];
  const after: TeamState = {
    ...before,
    agents: before.agents.map((a) => (a.id === "ada" ? { ...a, costUsd: 1.42, turns: 7, status: "error" as const } : a.id === "lead" ? { ...a, costUsd: 0.1, turns: 2 } : a)),
    // t4 was already ready; a PR sync touched it while you were away, which isn't news.
    tasks: [task("t1", "done", LEFT + 60_000), task("t2", "review", LEFT + 120_000), task("t3", "done", LEFT - 9000), task("t4", "review", LEFT + 90_000)],
    actionItems: [
      { id: "q1", agentId: "linus", question: "Business days or calendar days?", answer: null, at: LEFT + 30_000 },
      { id: "q2", agentId: "linus", question: "Old, answered", answer: "yes", at: LEFT - 100 },
      { id: "q3", agentId: "linus", question: "Dismissed", answer: null, dismissed: true, at: LEFT + 10 },
    ],
    messages: [
      { id: "m0", from: "lead", to: "human", text: "Plan: before you left", at: LEFT - 10 },
      { id: "m1", from: "lead", to: "human", text: "All 2 open tasks are in review.\nMerge them.", at: LEFT + 200_000 },
      { id: "m2", from: "lead", to: "ada", text: "Not for you", at: LEFT + 300_000 },
    ],
    log: [
      { id: "l1", agentId: "ada", kind: "result", text: "Opened a pull request for Task t2.", at: LEFT + 120_000 },
      { id: "l2", agentId: "ada", kind: "error", text: "Claude Code exited", at: LEFT + 5000 },
      { id: "l3", agentId: "linus", kind: "error", text: "Old problem", at: LEFT - 5000 },
    ],
  };
  return { before, after };
}

describe("the debrief", () => {
  it("says what merged, what's waiting for you and what each agent did since you left", () => {
    const { before, after } = away();
    const d = debrief(after, visitOf(before, LEFT), BACK);
    expect(d.merged.map((t) => t.id)).toEqual(["t1"]); // t3 merged before you left
    expect(d.ready.map((t) => t.id)).toEqual(["t2", "t4"]);
    expect(d.newlyReady).toBe(1);
    expect(d.questions.map((q) => q.id)).toEqual(["q1"]);
    expect(d.problems).toEqual(["Ada"]);
    expect(d.fromLead?.id).toBe("m1");
    expect(d.agents.map((a) => [a.name, a.turns, Number(a.spentUsd.toFixed(2)), a.lastSaid])).toEqual([
      ["Dr. Deadline", 2, 0.1, null],
      ["Ada", 3, 0.42, "Opened a pull request for Task t2."],
    ]);
    expect(Number(d.spentUsd.toFixed(2))).toBe(0.52);
    expect(d.quiet).toBe(false);
    expect(worthShowing(d)).toBe(true);
  });

  it("doesn't count routine command errors as problems, only someone stuck", () => {
    const { before, after } = away();
    const calm = { ...after, agents: after.agents.map((a) => ({ ...a, status: "idle" as const })) };
    expect(debrief(calm, visitOf(before, LEFT), BACK).problems).toEqual([]); // l2 is still in the log
  });

  it("stays shut when the only change is a PR sync touching a task that was already ready", () => {
    const { before } = away();
    const touched = { ...before, tasks: before.tasks.map((t) => (t.status === "review" ? { ...t, updatedAt: BACK - 1000 } : t)) };
    const d = debrief(touched, visitOf(before, LEFT), BACK);
    expect(d.newlyReady).toBe(0);
    expect(worthShowing(d)).toBe(false);
  });

  it("stays shut after a short absence, or when nothing happened", () => {
    const { before, after } = away();
    expect(worthShowing(debrief(after, visitOf(before, LEFT), LEFT + AWAY_MS - 1))).toBe(false);
    const still = debrief(before, visitOf(before, LEFT), BACK);
    expect(still.quiet).toBe(true);
    expect(worthShowing(still)).toBe(false);
  });

  it("counts spend from zero for agents hired since, and never negative for agents replaced", () => {
    const { before, after } = away();
    const visit = visitOf(before, LEFT);
    delete visit.cost.ada;
    delete visit.turns.ada;
    visit.cost.lead = 5; // the lead was replaced: less spend than before
    const d = debrief(after, visit, BACK);
    expect(d.agents.find((a) => a.id === "ada")).toMatchObject({ turns: 7, spentUsd: 1.42 });
    expect(d.agents.find((a) => a.id === "lead")).toMatchObject({ spentUsd: 0 });
  });

  it("writes time away and summaries the way people read them", () => {
    expect(awayFor(30_000)).toBe("under a minute");
    expect(awayFor(25 * 60_000)).toBe("25 min");
    expect(awayFor(BACK - LEFT)).toBe("2 h 14 min");
    expect(awayFor(3 * 60 * 60_000)).toBe("3 h");
    expect(awayFor(3 * 24 * 60 * 60_000)).toBe("3 days");
    expect(firstLine("\n  First line\nsecond")).toBe("First line");
    expect(firstLine("x".repeat(200), 10)).toBe(`${"x".repeat(9)}…`);
  });
});
