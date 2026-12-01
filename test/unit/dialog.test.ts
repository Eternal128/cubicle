import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import { bubbleHeight, bubbleMs, clipLine, currentLines, MAX_BUBBLE_CHARS, stackBubbles } from "../../src/web/office/dialog.js";

const state = () => {
  const s = initialState("acme", 2, true);
  s.log = [
    { id: "l1", agentId: "ada", kind: "text", text: "On it!", at: 1000 },
    { id: "l2", agentId: "ada", kind: "tool", text: "Editing a.ts", at: 1500 },
    { id: "l3", agentId: "linus", kind: "text", text: "Old thought", at: 0 },
  ];
  s.messages = [
    { id: "m1", from: "lead", to: "ada", text: "Ada, you're on the cart.", at: 1200 },
    { id: "m2", from: "human", to: "lead", text: "Build a shop", at: 1300 },
  ];
  return s;
};

describe("dialog bubbles", () => {
  it("shows each agent's latest line, from their log or their messages", () => {
    const lines = currentLines(state(), 2000);
    expect(lines.get("ada")).toMatchObject({ id: "l1", text: "On it!" });
    expect(lines.get("lead")).toMatchObject({ text: "Ada, you're on the cart." });
    expect(lines.has("human")).toBe(false);
  });

  it("ignores tool calls and drops lines once they're old", () => {
    // Ada's newest log entry is a tool call; her bubble still shows what she said.
    expect(currentLines(state(), 2000).get("ada")?.text).toBe("On it!");
    expect(currentLines(state(), 2000).has("linus")).toBe(true);
    expect(currentLines(state(), bubbleMs("Old thought") + 1).has("linus")).toBe(false);
    expect(currentLines(state(), 1000 + bubbleMs("On it!") + 1).has("ada")).toBe(false);
  });

  it("keeps long lines up longer, within a limit, and clips them", () => {
    expect(bubbleMs("hi")).toBeLessThan(bubbleMs("a much longer line of dialog"));
    expect(bubbleMs("x".repeat(1000))).toBe(9000);
    expect(clipLine("x".repeat(500))).toHaveLength(MAX_BUBBLE_CHARS);
    expect(clipLine("two\n\nlines")).toBe("two lines");
  });
});

describe("stacking bubbles", () => {
  it("leaves bubbles that don't touch alone", () => {
    const out = stackBubbles([
      { id: "a", x: 100, bottom: 300, text: "hi" },
      { id: "b", x: 600, bottom: 300, text: "hello" },
    ]);
    expect(out.get("a")).toBe(300);
    expect(out.get("b")).toBe(300);
  });

  it("lifts the one behind above its neighbour, so neither is hidden", () => {
    const front = { id: "front", x: 300, bottom: 320, text: "a fairly long line that wraps onto two lines here" };
    const back = { id: "back", x: 360, bottom: 300, text: "Right, let me take a look." };
    const out = stackBubbles([back, front]);
    expect(out.get("front")).toBe(320);
    expect(out.get("back")!).toBeLessThanOrEqual(320 - bubbleHeight(front.text) - 6);
  });
});
