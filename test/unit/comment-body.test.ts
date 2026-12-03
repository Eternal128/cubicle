import { describe, expect, it } from "vitest";
import { commentBody } from "../../src/shared/schemas.js";

const good = { path: "src/a.ts", line: 3, body: "Rename this." };
const ok = (v: unknown) => commentBody.safeParse(v).success;

describe("commentBody", () => {
  it("accepts a path, a line and a text", () => {
    expect(commentBody.parse(good)).toEqual(good);
  });

  it("trims the text and the path", () => {
    expect(commentBody.parse({ ...good, body: "  hi  ", path: " a.ts " })).toMatchObject({ body: "hi", path: "a.ts" });
  });

  it("refuses a missing field", () => {
    expect(ok({ line: 3, body: "x" })).toBe(false);
    expect(ok({ path: "a.ts", body: "x" })).toBe(false);
    expect(ok({ path: "a.ts", line: 3 })).toBe(false);
  });

  it("refuses empty or blank text and path", () => {
    expect(ok({ ...good, body: "" })).toBe(false);
    expect(ok({ ...good, body: "   " })).toBe(false);
    expect(ok({ ...good, path: "" })).toBe(false);
  });

  it("takes line 1 and refuses 0, negatives, fractions and strings", () => {
    expect(ok({ ...good, line: 1 })).toBe(true);
    expect(ok({ ...good, line: 0 })).toBe(false);
    expect(ok({ ...good, line: -2 })).toBe(false);
    expect(ok({ ...good, line: 1.5 })).toBe(false);
    expect(ok({ ...good, line: "3" })).toBe(false);
  });

  it("takes 1500 characters of text and refuses 1501", () => {
    expect(ok({ ...good, body: "a".repeat(1500) })).toBe(true);
    expect(ok({ ...good, body: "a".repeat(1501) })).toBe(false);
  });

  it("refuses a path with a line break, and unknown fields", () => {
    expect(ok({ ...good, path: "a.ts\nb.ts" })).toBe(false);
    expect(ok({ ...good, extra: 1 })).toBe(false);
  });
});
