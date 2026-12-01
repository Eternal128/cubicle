import { describe, expect, it } from "vitest";
import { CHECKERS } from "../../src/shared/checkers.js";
import { LEAD_NAME, WORKER_NAMES } from "../../src/shared/names.js";
import { allPersonFrames, PERSON_H, PERSON_W, paletteFor } from "../../src/web/office/pixel/person.js";
import { toRuns } from "../../src/web/office/pixel/Px.js";

describe("pixel people", () => {
  it("draws every frame on a 12×17 grid using only palette colours", () => {
    const allowed = new Set([".", ...Object.keys(paletteFor("Ada"))]);
    for (const rows of allPersonFrames()) {
      expect(rows).toHaveLength(PERSON_H);
      for (const row of rows) {
        expect(row).toHaveLength(PERSON_W);
        for (const ch of row) expect(allowed.has(ch), `unknown pixel "${ch}" in ${row}`).toBe(true);
      }
    }
  });

  it("gives every team member their own look", () => {
    const shirts = [LEAD_NAME, ...WORKER_NAMES, ...CHECKERS.map((c) => c.name)].map((n) => paletteFor(n).T);
    expect(new Set(shirts).size).toBe(shirts.length);
  });
});

describe("toRuns", () => {
  it("merges same-colour pixels in a row and skips transparent ones", () => {
    expect(toRuns(["aab.a", "...bb"], { a: "red", b: "blue" })).toEqual([
      { x: 0, y: 0, w: 2, color: "red" },
      { x: 2, y: 0, w: 1, color: "blue" },
      { x: 4, y: 0, w: 1, color: "red" },
      { x: 3, y: 1, w: 2, color: "blue" },
    ]);
  });
});
