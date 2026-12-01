import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import type { TeamState } from "../../src/shared/types.js";
import { cuesBetween } from "../../src/web/sound/cues.js";

const base = (): TeamState => ({ ...initialState("acme", 2, true), running: true });
const task = (id: string, status: TeamState["tasks"][number]["status"]) => ({
  id, title: id, description: "", status, assigneeId: "ada", branch: "feat/x", prUrl: null, note: null, createdAt: 1, updatedAt: 1,
});

describe("sound cues", () => {
  it("is silent on the first snapshot", () => {
    expect(cuesBetween(null, base())).toEqual([]);
  });

  it("chimes when someone needs you, above anything else", () => {
    const before = base();
    const after = structuredClone(before);
    after.actionItems = [{ id: "a1", agentId: "ada", question: "?", answer: null, at: 1 }];
    after.messages = [{ id: "m1", from: "lead", to: "human", text: "hi", at: 1 }];
    expect(cuesBetween(before, after)).toEqual(["question", "message"]);
  });

  it("dings when a pull request is ready for you, and plays a fanfare when a task is done", () => {
    const before = base();
    before.tasks = [task("t1", "in_progress"), task("t2", "review")];
    const after = structuredClone(before);
    after.tasks[0]!.status = "review";
    expect(cuesBetween(before, after)).toEqual(["pr"]);
    after.tasks[1]!.status = "done";
    expect(cuesBetween(before, after)).toEqual(["pr", "done"]);
  });

  it("sounds when someone gets stuck", () => {
    const before = base();
    const after = structuredClone(before);
    after.agents[1]!.status = "error";
    expect(cuesBetween(before, after)).toEqual(["error"]);
  });

  it("stays quiet for routine work: new notes, missions, agents talking, review feedback, the team starting", () => {
    const before = { ...base(), running: false };
    before.tasks = [task("t1", "review"), task("t2", "assigned")];
    const after = structuredClone(before);
    after.running = true;
    after.tasks.push(task("t3", "backlog"));
    after.tasks[0]!.status = "in_progress";
    after.tasks[1]!.status = "in_progress";
    after.agents[1]!.status = "working";
    after.messages = [
      { id: "m1", from: "lead", to: "ada", text: "Your mission", at: 1 },
      { id: "m2", from: "ada", to: "linus", text: "hey", at: 1 },
      { id: "m3", from: "human", to: "lead", text: "Build it", at: 1 },
    ];
    expect(cuesBetween(before, after)).toEqual([]);
  });
});
