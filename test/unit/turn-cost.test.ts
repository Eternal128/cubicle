// What a finished turn adds to an agent's spend. Claude Code reports a resumed
// session's running total, not the turn's own cost; counting that total every
// turn made long-lived agents look many times more expensive than they were
// (and hit their budget early). Measured with Claude Code 2.1.333: a second
// turn on a resumed session reported turn one's cost plus its own.
import { describe, expect, it } from "vitest";
import { turnCost, turnTokens } from "../../src/server/core/orchestrator.js";
import { configSchema } from "../../src/shared/schemas.js";
import type { TokenUsage } from "../../src/shared/types.js";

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

  it("marks the cost unknown when the runtime reports no price (Codex), and adds nothing", () => {
    expect(turnCost(agent(0.3, "s1", { sessionId: "s1", usd: 0.3 }), { costUsd: null, sessionTotal: true })).toEqual({
      costUsd: 0.3,
      sessionCost: { sessionId: "s1", usd: 0.3 },
      costUnknown: true,
    });
  });
});

// Codex reports tokens as the thread's running total (codex-rs/exec: usage_from_last_total),
// and restores that total when a thread is resumed. Read from the source, not measured.
describe("turnTokens", () => {
  const t = (input: number, cachedInput: number, output: number, reasoningOutput: number): TokenUsage => ({ input, cachedInput, output, reasoningOutput });
  type A = Parameters<typeof turnTokens>[0];

  it("counts a running session total once", () => {
    let a: A = { sessionId: "th1" };
    for (const total of [t(1200, 1000, 300, 100), t(2400, 2000, 600, 200), t(3600, 3000, 900, 300)]) a = { ...a, ...turnTokens(a, { tokens: total, sessionTotal: true }) };
    expect(a.tokens).toEqual(t(3600, 3000, 900, 300));
    expect(a.sessionTokens).toEqual({ sessionId: "th1", tokens: t(3600, 3000, 900, 300) });
  });

  it("starts from zero in a new session, keeping what earlier sessions used", () => {
    const a: A = { sessionId: "th2", tokens: t(100, 0, 10, 0), sessionTokens: { sessionId: "th1", tokens: t(100, 0, 10, 0) } };
    expect(turnTokens(a, { tokens: t(50, 0, 5, 0), sessionTotal: true }).tokens).toEqual(t(150, 0, 15, 0));
  });

  it("counts a total that went down as all new (the runtime started counting again)", () => {
    const a: A = { sessionId: "th1", tokens: t(5000, 0, 500, 0), sessionTokens: { sessionId: "th1", tokens: t(5000, 0, 500, 0) } };
    expect(turnTokens(a, { tokens: t(800, 0, 90, 0), sessionTotal: true }).tokens).toEqual(t(5800, 0, 590, 0));
  });

  it("adds a turn's own tokens as is, and changes nothing without tokens", () => {
    expect(turnTokens({ sessionId: null, tokens: t(1, 1, 1, 1) }, { tokens: t(2, 2, 2, 2) }).tokens).toEqual(t(3, 3, 3, 3));
    expect(turnTokens({ sessionId: "s" }, {})).toEqual({});
  });
});

describe("the runtime setting", () => {
  it("defaults to Claude Code, accepts agent-sdk and codex, and refuses anything else with a plain message", () => {
    expect(configSchema.parse({}).runtime).toBe("claude");
    expect(configSchema.parse({ runtime: "agent-sdk" }).runtime).toBe("agent-sdk");
    expect(configSchema.parse({ runtime: "codex" }).runtime).toBe("codex");
    const bad = configSchema.safeParse({ runtime: "gemini" });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toBe('runtime is "claude", "agent-sdk" or "codex".');
  });
});
