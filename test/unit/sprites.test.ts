import { describe, expect, it } from "vitest";
import { CHECKERS } from "../../src/shared/checkers.js";
import { LEAD_NAME, WORKER_NAMES } from "../../src/shared/names.js";
import { allPersonFrames, PERSON_H, PERSON_W, paletteFor, personRows } from "../../src/web/office/pixel/person.js";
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

// The office redraws walkers every frame; <Sprite> only skips work when it gets the very same rows and palette.
describe("sprite caches", () => {
  it("hands back the same rows for the same frame", () => {
    expect(personRows("short", "down", "stand")).toBe(personRows("short", "down", "stand"));
    const cape = personRows("short", "up", "typeA", { cape: true, monocle: true });
    expect(personRows("short", "up", "typeA", { cape: true, monocle: true })).toBe(cape);
  });

  it("builds different rows for a different style, direction, frame or costume", () => {
    const base = personRows("short", "down", "stand");
    expect(personRows("long", "down", "stand")).not.toEqual(base);
    expect(personRows("short", "up", "stand")).not.toEqual(base);
    expect(personRows("short", "down", "stepA")).not.toEqual(base);
    expect(personRows("short", "down", "stand", { cape: true })).not.toEqual(base);
    expect(personRows("short", "down", "stand", { monocle: true })).not.toEqual(personRows("short", "down", "stand", { cape: true }));
  });

  it("treats no costume and an empty one as the same look", () => {
    expect(personRows("curly", "right", "stepA", {})).toBe(personRows("curly", "right", "stepA"));
  });

  it("shares rows that callers can't change", () => {
    expect(Object.isFrozen(personRows("long", "left", "stand"))).toBe(true);
    expect(Object.isFrozen(paletteFor("Ada"))).toBe(true);
  });

  it("hands back the same palette for the same person, and different ones for different people", () => {
    expect(paletteFor("Linus")).toBe(paletteFor("Linus"));
    expect(paletteFor("Linus")).not.toBe(paletteFor("Grace"));
  });

  it("finds runs by identity and by content alike", () => {
    const rows = personRows("short", "down", "stand");
    const palette = paletteFor("Ada");
    const runs = toRuns(rows, palette);
    expect(toRuns(rows, palette)).toBe(runs);
    // A copy with the same pixels gets the same runs.
    expect(toRuns([...rows], { ...palette })).toEqual(runs);
    expect(toRuns(rows, paletteFor("Grace"))).not.toEqual(runs);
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

