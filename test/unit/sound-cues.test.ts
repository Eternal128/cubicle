import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import type { TeamState } from "../../src/shared/types.js";
import { anyoneTyping, cuesBetween } from "../../src/web/sound/cues.js";

const base = (): TeamState => ({ ...initialState("acme", 2, true), running: true });
const task = (id: string, status: TeamState["tasks"][number]["status"]) => ({
  id, title: id, description: "", status, assigneeId: "ada", branch: "feat/x", prUrl: null, note: null, createdAt: 1, updatedAt: 1,
});

describe("sound cues", () => {
  it("is silent on the first snapshot", () => {
    expect(cuesBetween(null, base())).toEqual([]);
  });

  it("plays a chime when someone needs you, above anything else", () => {
    const before = base();
    const after = structuredClone(before);
    after.actionItems = [{ id: "a1", agentId: "ada", question: "?", answer: null, at: 1 }];
    after.messages = [{ id: "m1", from: "lead", to: "ada", text: "hi", at: 1 }];
    after.tasks = [task("t1", "backlog")];
    expect(cuesBetween(before, after)).toEqual(["question", "scheme"]);
  });

  it("dings for a PR and plays a fanfare when a task is done", () => {
    const before = base();
    before.tasks = [task("t1", "in_progress"), task("t2", "review")];
    const after = structuredClone(before);
    after.tasks[0]!.status = "review";
    expect(cuesBetween(before, after)).toEqual(["pr"]);
    after.tasks[1]!.status = "done";
    expect(cuesBetween(before, after)).toEqual(["done", "pr"]);
  });

  it("plays a \"hmm\" when review feedback sends a task back", () => {
    const before = base();
    before.tasks = [task("t1", "review")];
    const after = structuredClone(before);
    after.tasks[0]!.status = "in_progress";
    expect(cuesBetween(before, after)).toEqual(["review"]);
  });

  it("plays the boss's sinister riff when the lead hands out a mission", () => {
    const before = base();
    const after = structuredClone(before);
    after.messages = [{ id: "m9", from: "lead", to: "ada", text: "Your mission…", at: 1 }];
    expect(cuesBetween(before, after)).toEqual(["scheme"]);
    const chat = structuredClone(before);
    chat.messages = [{ id: "m8", from: "ada", to: "linus", text: "hey", at: 1 }];
    expect(cuesBetween(before, chat)).toEqual(["chat"]);
  });

  it("tells messages to you apart from agents chatting, and ignores your own", () => {
    const before = base();
    const toYou = structuredClone(before);
    toYou.messages = [{ id: "m1", from: "lead", to: "human", text: "Plan", at: 1 }];
    expect(cuesBetween(before, toYou)).toEqual(["message"]);
    const yours = structuredClone(before);
    yours.messages = [{ id: "m2", from: "human", to: "lead", text: "Build it", at: 1 }];
    expect(cuesBetween(before, yours)).toEqual([]);
  });

  it("sounds when the team starts and when someone gets stuck", () => {
    const before = { ...base(), running: false };
    const after = structuredClone(before);
    after.running = true;
    after.agents[1]!.status = "error";
    expect(cuesBetween(before, after)).toEqual(["error", "start"]);
  });

  it("types only while the team runs and someone is working", () => {
    const s = base();
    expect(anyoneTyping(s)).toBe(false);
    s.agents[1]!.status = "working";
    expect(anyoneTyping(s)).toBe(true);
    expect(anyoneTyping({ ...s, running: false })).toBe(false);
  });
});
