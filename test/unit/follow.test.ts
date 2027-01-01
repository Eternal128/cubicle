// Following the newest line, and counting what you haven't read, once a list is at its cap.
import { describe, expect, it } from "vitest";
import type { Message } from "../../src/shared/types.js";
import { unreadSince } from "../../src/web/data/reducer.js";
import { atEnd, stillFollowing } from "../../src/web/ui/follow.js";

describe("following a growing list", () => {
  it("counts a few pixels from the end as the end, and further up as reading", () => {
    expect(atEnd({ scrollHeight: 1000, clientHeight: 400, scrollTop: 600 })).toBe(true);
    expect(atEnd({ scrollHeight: 1000, clientHeight: 400, scrollTop: 570 })).toBe(true);
    expect(atEnd({ scrollHeight: 1000, clientHeight: 400, scrollTop: 300 })).toBe(false);
  });
});

describe("whether a scroll stops the following", () => {
  const list = (scrollTop: number) => ({ scrollHeight: 1000, clientHeight: 400, scrollTop });
  it("stops when you scroll up, and starts again at the end", () => {
    expect(stillFollowing(true, 600, list(300))).toBe(false);
    expect(stillFollowing(false, 300, list(400))).toBe(false);
    expect(stillFollowing(false, 400, list(600))).toBe(true);
  });
  it("goes on when the list grew before the scroll was heard", () => {
    expect(stillFollowing(true, 500, list(500))).toBe(true);
  });
});

describe("unread messages", () => {
  const message = (n: number, to = "human"): Message => ({ id: `m${n}`, from: "lead", to, text: "", at: n });
  const list = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => message(from + i));

  it("counts the ones to you since the last you saw", () => {
    expect(unreadSince([...list(0, 3), message(3, "ada"), message(4)], "m1")).toBe(2);
    expect(unreadSince(list(0, 3), "m2")).toBe(0);
    expect(unreadSince(list(0, 3), null)).toBe(3);
  });

  it("keeps counting when the list is full and its length stands still", () => {
    expect(unreadSince(list(2, 302), "m299")).toBe(2);
    expect(unreadSince(list(500, 800), "m299")).toBe(300); // the last one you saw has dropped off
  });
});
