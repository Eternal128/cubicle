import { describe, expect, it } from "vitest";
import { EMPTY_SCENE, onGrid, type Placed, sameScene, sceneOf, translate } from "../../src/web/office/scene.js";

const at = (id: string, x: number, y: number, pose: Placed["pose"] = "standing", facing: Placed["facing"] = "down"): Placed => ({
  id,
  x,
  y,
  pose,
  facing,
});

describe("the people layer's scene", () => {
  it("snaps positions to whole art pixels", () => {
    expect(onGrid({ x: 10, y: 14.6 })).toEqual({ x: 9, y: 15 });
    expect(onGrid({ x: 3, y: -4.6 })).toEqual({ x: 3, y: -6 });
  });

  it("draws people back to front by y, keeping team order on a tie", () => {
    const scene = sceneOf([at("a", 0, 300), at("b", 0, 100), at("c", 50, 300), at("d", 0, 200)]);
    expect(scene.order).toEqual(["b", "d", "a", "c"]);
  });

  it("lifts each sofa sitter's tag a row above the one on their left", () => {
    const scene = sceneOf([at("a", 300, 500, "lounging"), at("b", 240, 500, "lounging"), at("c", 360, 500, "lounging"), at("d", 0, 500, "seated")]);
    expect(scene.lifts).toEqual({ a: 22, c: 44 });
  });

  it("is the same scene when only positions change", () => {
    const before = sceneOf([at("a", 0, 100, "walking", "right"), at("b", 0, 200)]);
    const after = sceneOf([at("a", 60, 102, "walking", "right"), at("b", 0, 200)]);
    expect(sameScene(before, after)).toBe(true);
  });

  it("is a new scene when the order, a pose, a direction, a tag lift or who is shown changes", () => {
    const base = sceneOf([at("a", 0, 100, "walking", "right"), at("b", 0, 200)]);
    expect(sameScene(base, sceneOf([at("a", 0, 300, "walking", "right"), at("b", 0, 200)]))).toBe(false);
    expect(sameScene(base, sceneOf([at("a", 0, 100, "standing", "right"), at("b", 0, 200)]))).toBe(false);
    expect(sameScene(base, sceneOf([at("a", 0, 100, "walking", "up"), at("b", 0, 200)]))).toBe(false);
    expect(sameScene(base, sceneOf([at("a", 0, 100, "walking", "right")]))).toBe(false);
    expect(sameScene(EMPTY_SCENE, base)).toBe(false);
    const sofa = sceneOf([at("a", 0, 500, "lounging"), at("b", 60, 500, "lounging")]);
    const swapped = sceneOf([at("a", 120, 500, "lounging"), at("b", 60, 500, "lounging")]);
    expect(sameScene(sofa, swapped)).toBe(false);
  });

  it("writes a plain SVG translate", () => {
    expect(translate(12, -3)).toBe("translate(12 -3)");
  });
});
