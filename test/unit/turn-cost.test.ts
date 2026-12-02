// What a finished turn adds to an agent's spend. Claude Code reports a resumed
// session's running total, not the turn's own cost; counting that total every
// turn made long-lived agents look many times more expensive than they were
// (and hit their budget early). Measured with Claude Code 2.1.333: a second
// turn on a resumed session reported turn one's cost plus its own.
import { describe, expect, it } from "vitest";
import { turnCost } from "../../src/server/core/orchestrator.js";

const agent = (costUsd: number, sessionId: string | null, sessionCost?: { sessionId: string; usd: number }) => ({ costUsd, sessionId, sessionCost });

describe("turnCost", () => {
  it("counts a running session total once: each turn adds only what's new", () => {
    let a = agent(0, "s1");
    for (const total of [0.12, 0.135, 0.142]) a = { ...a, ...turnCost(a, { costUsd: total, sessionTotal: true }) };
    expect(a.costUsd).toBe(0.142); // not 0.12 + 0.135 + 0.142
    expect(a.sessionCost).toEqual({ sessionId: "s1", usd: 0.142 });
  });

  it("starts from zero in a new session (after a restart, say)", () => {
    const after = turnCost(agent(0.5, "s2", { sessionId: "s1", usd: 0.5 }), { costUsd: 0.04, sessionTotal: true });
    expect(after).toEqual({ costUsd: 0.54, sessionCost: { sessionId: "s2", usd: 0.04 } });
  });

  it("adds a turn's own cost as is (the scripted demo reports per turn)", () => {
    expect(turnCost(agent(0.2, "demo-ada"), { costUsd: 0.05 })).toMatchObject({ costUsd: 0.25 });
  });

  it("never subtracts, and counts a total from a turn with no session yet", () => {
    expect(turnCost(agent(1, "s1", { sessionId: "s1", usd: 0.3 }), { costUsd: 0.2, sessionTotal: true }).costUsd).toBe(1);
    expect(turnCost(agent(0, null), { costUsd: 0.07, sessionTotal: true })).toEqual({ costUsd: 0.07, sessionCost: undefined });
  });
});
