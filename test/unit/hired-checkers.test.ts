import { describe, expect, it } from "vitest";
import { hiredCheckers, initialState } from "../../src/server/core/team.js";

describe("hiredCheckers", () => {
  it("hires every checker a config doesn't mention, so a new team gets QA, the reviewer and the auditors", () => {
    const hired = hiredCheckers({});
    expect(Object.values(hired).every((c) => c.enabled)).toBe(true);
    const roles = initialState("acme", 2, false, undefined, hired).agents.map((a) => a.role);
    expect(roles).toEqual(expect.arrayContaining(["lead", "worker", "qa", "security", "accessibility", "performance", "reviewer"]));
  });

  it("keeps a checker you turned off, and the name and model you gave one", () => {
    const hired = hiredCheckers({ performance: { enabled: false, name: "Donald" }, reviewer: { enabled: true, name: "Grace", model: "opus" } });
    expect(hired.performance.enabled).toBe(false);
    expect(hired.reviewer).toEqual({ enabled: true, name: "Grace", model: "opus" });
    const roles = initialState("acme", 2, false, undefined, hired).agents.map((a) => a.role);
    expect(roles).not.toContain("performance");
  });
});
