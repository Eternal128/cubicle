// How spend and tokens read in the UI. A Codex agent's cost is unknown (it
// reports tokens, not a price), and must never show as $0.00.
import { describe, expect, it } from "vitest";
import { costUnknown, totalCost } from "../../src/web/data/reducer.js";
import { spend, tokenCount } from "../../src/web/ui/time.js";
import type { TeamState } from "../../src/shared/types.js";

describe("spend", () => {
  it("shows dollars when they're known", () => {
    expect(spend(1.234, false)).toBe("$1.23");
    expect(spend(0, false)).toBe("$0.00");
  });

  it("says unknown instead of $0.00 when part of the cost has no price", () => {
    expect(spend(0, true)).toBe("Unknown");
    expect(spend(0.5, true)).toBe("$0.50 + unknown");
  });
});

describe("tokenCount", () => {
  it("reads at a glance", () => {
    expect(tokenCount(950)).toBe("950");
    expect(tokenCount(1234)).toBe("1.2k");
    expect(tokenCount(24_763)).toBe("25k");
    expect(tokenCount(4_100_000)).toBe("4.1M");
  });
});

describe("the team's total", () => {
  it("is unknown when any agent's cost is", () => {
    const state = (agents: Partial<TeamState["agents"][number]>[]) => ({ agents }) as unknown as TeamState;
    expect(costUnknown(state([{ costUsd: 1 }, { costUsd: 0, costUnknown: true }]))).toBe(true);
    expect(costUnknown(state([{ costUsd: 1 }]))).toBe(false);
    expect(totalCost(state([{ costUsd: 1 }, { costUsd: 0.5, costUnknown: true }]))).toBe(1.5);
  });
});
