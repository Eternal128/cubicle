import { describe, expect, it } from "vitest";
import { contextLeft } from "../../src/web/ui/context.js";

describe("contextLeft", () => {
  it("shows the share and tokens left", () => {
    expect(contextLeft({ used: 31_000, model: "m", window: 200_000 })).toEqual({ text: "84% left", detail: "169k of 200k tokens left" });
  });

  it("says Unknown when anything is missing", () => {
    for (const context of [undefined, { used: null, model: "m", window: 200_000 }, { used: 5, model: "m", window: null }]) {
      expect(contextLeft(context).text).toBe("Unknown");
    }
  });

  it("never goes negative, and doesn't round a sliver down to nothing", () => {
    expect(contextLeft({ used: 250_000, model: "m", window: 200_000 })).toEqual({ text: "0% left", detail: "0 of 200k tokens left" });
    expect(contextLeft({ used: 199_000, model: "m", window: 200_000 }).text).toBe("<1% left");
  });

  it("goes back up when the context shrinks, as after compaction", () => {
    expect(contextLeft({ used: 180_000, model: "m", window: 200_000 }).text).toBe("10% left");
    expect(contextLeft({ used: 40_000, model: "m", window: 200_000 }).text).toBe("80% left");
  });
});
