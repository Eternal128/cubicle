// Answering the lead's plan card: which answers start the plan, and what a
// click on Keep planning sends when you've typed the change.
import { describe, expect, it } from "vitest";
import { isGoAhead } from "../../src/server/core/tool-host.js";
import { PLAN_KEEP, PLAN_START } from "../../src/shared/types.js";
import { choiceAnswer, choiceForKey } from "../../src/web/panels/ActionItems.js";

describe("a yes to the plan", () => {
  it.each([
    "Start",
    "start.",
    "Yes",
    "OK!",
    "Yes, start it",
    "Yes start it please",
    "Go ahead",
    "Go for it!",
    "Looks good, go ahead",
    "Looks good to me",
    "Sounds good",
    "LGTM",
    "Approved, thanks",
    "Sure, let's start",
    "Do it",
    "👍",
  ])("starts the plan: %s", (answer) => {
    expect(isGoAhead(answer)).toBe(true);
  });

  it.each([
    "Keep planning",
    "Yes, but rename task 2",
    "Start with the cart tests",
    "Don't start yet",
    "No",
    "Not yet",
    "Do the cart tests first",
    "Looks good, but drop the dark mode task",
    "it",
    "",
  ])("is a change to make: %s", (answer) => {
    expect(isGoAhead(answer)).toBe(false);
  });
});

describe("picking a choice on the card", () => {
  const plan = { plan: { taskIds: ["t1"] } };

  it("sends what you typed when you pick Keep planning", () => {
    expect(choiceAnswer(plan, PLAN_KEEP, "  Do the cart tests first ")).toBe("Do the cart tests first");
  });

  it("sends the label when the box is empty, or for any other choice", () => {
    expect(choiceAnswer(plan, PLAN_KEEP, "   ")).toBe(PLAN_KEEP);
    expect(choiceAnswer(plan, PLAN_START, "Do the cart tests first")).toBe(PLAN_START);
    expect(choiceAnswer({}, "Business days", "calendar days")).toBe("Business days"); // not a plan: a click is the answer
  });
});

describe("a number key on a question's choices", () => {
  const key = (k: string, held: object = {}) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, ...held });
  it("picks that choice, and nothing for other keys", () => {
    expect(choiceForKey(key("2"), ["Start", "Keep planning"])).toBe("Keep planning");
    for (const k of ["0", "3", "Enter", " "]) expect(choiceForKey(key(k), ["Start", "Keep planning"])).toBeUndefined();
  });
  it("leaves the browser's own keys alone: Cmd+1 switches tabs, it doesn't start a plan", () => {
    for (const held of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) expect(choiceForKey(key("1", held), ["Start"])).toBeUndefined();
  });
});
