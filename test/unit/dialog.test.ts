import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import { BUBBLE_W, bubbleHeight, bubbleMs, bubbleWidth, clipLine, currentLines, layoutBubbles, MAX_BUBBLE_CHARS, MAX_BUBBLES } from "../../src/web/office/dialog.js";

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

describe("placing bubbles", () => {
  const say = (id: string, x: number, bottom: number, text: string, at = 1) => ({ id, x, bottom, text, at });

  it("leaves bubbles that don't touch alone, centred over the speaker", () => {
    const out = layoutBubbles([say("a", 200, 300, "hi"), say("b", 600, 300, "hello")], 1000);
    expect(out.get("a")).toEqual({ cx: 200, bottom: 300, tail: 0 });
    expect(out.get("b")).toEqual({ cx: 600, bottom: 300, tail: 0 });
  });

  it("sizes a bubble to its whole line, up to a maximum", () => {
    expect(bubbleWidth("Hi")).toBeLessThan(60);
    expect(bubbleWidth("x".repeat(200))).toBe(BUBBLE_W);
    expect(bubbleHeight("x".repeat(120))).toBeGreaterThan(bubbleHeight("short"));
  });

  it("keeps bubbles inside the office, with the tail still on the speaker", () => {
    const text = "A line long enough to need the full bubble width, near the edge";
    const left = layoutBubbles([say("a", 20, 300, text)], 1000).get("a")!;
    expect(left.cx - bubbleWidth(text) / 2).toBeGreaterThanOrEqual(0);
    expect(left.tail).toBeLessThan(0);
    const right = layoutBubbles([say("b", 995, 300, text)], 1000).get("b")!;
    expect(right.cx + bubbleWidth(text) / 2).toBeLessThanOrEqual(1000);
    expect(right.tail).toBeGreaterThan(0);
  });

  it("moves the newer bubble out of the way; the one already up stays put", () => {
    const older = say("older", 300, 320, "a fairly long line that wraps onto two lines here", 1);
    const newer = say("newer", 360, 330, "Right, let me take a look.", 2);
    const out = layoutBubbles([newer, older], 1000);
    expect(out.get("older")!.bottom).toBe(320);
    expect(out.get("newer")!.bottom).toBeLessThanOrEqual(320 - bubbleHeight(older.text) - 6);
  });

  it("shows only the newest few, and drops one with no room above", () => {
    const many = ["a", "b", "c", "d"].map((id, i) => say(id, 500, 400, "hello", i));
    expect([...layoutBubbles(many, 1000).keys()].sort()).toEqual(["b", "c", "d"].slice(0, MAX_BUBBLES));
    expect(layoutBubbles([say("top", 500, 20, "x".repeat(100))], 1000).size).toBe(0);
  });
});
