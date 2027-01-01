import { describe, expect, it } from "vitest";
import { outside } from "../../src/web/ui/Modal.js";

describe("a click outside a window", () => {
  const box = { left: 100, right: 300, top: 50, bottom: 200 };
  it("is one on the backdrop around it, not on its edge, padding or scrollbar", () => {
    expect(outside(box, 99, 100)).toBe(true);
    expect(outside(box, 200, 201)).toBe(true);
    expect(outside(box, 100, 50)).toBe(false);
    expect(outside(box, 299, 199)).toBe(false);
  });
});
