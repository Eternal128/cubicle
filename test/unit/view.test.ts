import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import { activityItems } from "../../src/web/panels/ActivityFeed.js";
import { clampView, FIT, isFit, MAX_SCALE, panBy, zoomAt } from "../../src/web/office/view.js";

const W = 1000;
const H = 400;

describe("zooming and panning the office", () => {
  it("zooms around the point under the cursor", () => {
    const v = zoomAt(FIT, 2, 300, 200, W, H);
    expect(v.scale).toBe(2);
    // The office point at (300, 200) stays under the cursor: 300 * 2 + x = 300.
    expect(300 * v.scale + v.x).toBeCloseTo(300);
    expect(200 * v.scale + v.y).toBeCloseTo(200);
  });

  it("stays between fit and the maximum, and fitting resets the offset", () => {
    expect(zoomAt(FIT, 100, 500, 200, W, H).scale).toBe(MAX_SCALE);
    expect(zoomAt(zoomAt(FIT, 2, 100, 100, W, H), 0.1, 100, 100, W, H)).toEqual(FIT);
    expect(isFit(FIT)).toBe(true);
  });

  it("moves the office at the zoom it fits at, too", () => {
    const moved = panBy(FIT, 120, -60, W, H);
    expect(moved).toEqual({ scale: 1, x: 120, y: -60 });
    expect(isFit(moved)).toBe(false); // the Fit button puts it back
    expect(panBy(FIT, 99_999, 99_999, W, H)).toEqual({ scale: 1, x: W / 2, y: H / 2 }); // half of it always stays in sight
  });

  it("won't let the office be dragged out of sight", () => {
    const zoomed = zoomAt(FIT, 2, 500, 200, W, H);
    const far = panBy(zoomed, 99_999, -99_999, W, H);
    expect(far.x).toBe(W / 2);
    expect(far.y).toBe(H / 2 - H * 2);
    expect(clampView({ scale: 0.2, x: 0, y: 0 }, W, H).scale).toBe(1);
  });
});

describe("the activity feed", () => {
  it("merges what agents did and said with messages, newest first, and filters by person", () => {
    const state = initialState("acme", 2, true);
    state.log = [
      { id: "l1", agentId: "ada", kind: "tool", text: "Editing src/a.ts", at: 1 },
      { id: "l2", agentId: "ada", kind: "system", text: "Turn 1", at: 2 },
      { id: "l3", agentId: "linus", kind: "text", text: "On it.", at: 3 },
    ];
    state.messages = [{ id: "m1", from: "lead", to: "ada", text: "Your mission", at: 4 }];
    expect(activityItems(state, null).map((i) => [i.who, i.kind])).toEqual([
      ["Dr. Deadline → Ada", "message"],
      ["Linus", "said"],
      ["Ada", "did"],
    ]);
    expect(activityItems(state, "ada").map((i) => i.id)).toEqual(["m1", "l1"]);
  });
});
