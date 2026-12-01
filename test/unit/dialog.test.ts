import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import { clipLine, currentLines, latestLine, lineMs, MAX_LINE_CHARS } from "../../src/web/office/dialog.js";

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

describe("what people are saying", () => {
  it("shows each agent's latest line, from their log or their messages", () => {
    const lines = currentLines(state(), 2000);
    expect(lines.get("ada")).toMatchObject({ id: "l1", text: "On it!" });
    expect(lines.get("lead")).toMatchObject({ text: "Ada, you're on the cart." });
    expect(lines.has("human")).toBe(false);
  });

  it("ignores tool calls and drops lines once they're old", () => {
    // Ada's newest log entry is a tool call; what she said is still her line.
    expect(currentLines(state(), 2000).get("ada")?.text).toBe("On it!");
    expect(currentLines(state(), 2000).has("linus")).toBe(true);
    expect(currentLines(state(), lineMs("Old thought") + 1).has("linus")).toBe(false);
    expect(currentLines(state(), 1000 + lineMs("On it!") + 1).has("ada")).toBe(false);
  });

  it("keeps long lines up longer, within a limit, and clips them", () => {
    expect(lineMs("hi")).toBeLessThan(lineMs("a much longer line of dialog"));
    expect(lineMs("x".repeat(1000))).toBe(9000);
    expect(clipLine("x".repeat(500))).toHaveLength(MAX_LINE_CHARS);
    expect(clipLine("two\n\nlines")).toBe("two lines");
  });
});

describe("the caption", () => {
  it("shows only the newest line anyone is saying, and who said it", () => {
    expect(latestLine(state(), 2000)).toMatchObject({ agentId: "lead", line: { text: "Ada, you're on the cart." } });
    const later = state();
    later.log.push({ id: "l4", agentId: "linus", kind: "text", text: "Fixing the weekend case.", at: 1900 });
    expect(latestLine(later, 2000)).toMatchObject({ agentId: "linus", line: { id: "l4" } });
  });

  it("goes quiet once every line is old", () => {
    expect(latestLine(state(), 100_000)).toBeNull();
  });
});
