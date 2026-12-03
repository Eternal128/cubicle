// QA: more edge cases of rate-limit waits, on an injected clock.
import { describe, expect, it } from "vitest";
import { type Clock, Orchestrator } from "../../src/server/core/orchestrator.js";
import { planRateLimit, resetTimeMs, waitingOnRateLimit } from "../../src/server/core/rate-limit.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { configSchema } from "../../src/shared/schemas.js";
import { StreamParser } from "../../src/server/runtime/stream-parser.js";
import type { AgentRuntime, RateLimit, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

const HOUR = 3_600_000;
const START = 1_800_000_000_000;

function setup(limits: RateLimit[], capHours?: number) {
  let now = START;
  let timers: { at: number; fn: () => void }[] = [];
  const clock: Clock = {
    now: () => now,
    setTimer(fn, ms) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => (timers = timers.filter((t) => t !== timer));
    },
  };
  const store = Store.load(initialState("repo", 1, true), null);
  const prompts: string[] = [];
  const runtime: AgentRuntime = {
    name: "limited",
    async *runTurn(request: TurnRequest) {
      prompts.push(request.prompt);
      const rateLimit = limits.shift();
      if (rateLimit) yield { type: "error", message: "Nope", rateLimit };
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    clock,
    rateLimitMaxWaitHours: capHours,
  });
  orchestrator.start();
  const run = async (action: () => void) => {
    action();
    await orchestrator.whenIdle();
  };
  const advance = (ms: number) =>
    run(() => {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      for (const t of due) t.fn();
    });
  const say = (text: string) => run(() => orchestrator.notify("lead", "human", text));
  return {
    store,
    orchestrator,
    prompts,
    say,
    advance,
    run,
    timers: () => timers.length,
    lead: () => store.agent("lead")!,
    items: () => store.snapshot().actionItems,
  };
}

const resetIn = (ms: number): RateLimit => ({ resetsAt: (START + ms) / 1000 });

describe("rate limit waits (QA)", () => {
  it("never retries on its own when the reset time can't be read, however long it waits", async () => {
    const t = setup([{}]);
    await t.say("Plan it");
    await t.advance(48 * HOUR);
    expect(t.prompts).toHaveLength(1);
    expect(t.items()).toHaveLength(1);
    expect(t.items()[0]!.question).toMatch(/rate limit/);
    expect(t.lead().rateLimitedUntil ?? null).toBeNull();
  });

  it("never retries on its own when the reset is past the default cap", async () => {
    const t = setup([resetIn(6 * HOUR + 1000)]);
    await t.say("Plan it");
    await t.advance(24 * HOUR);
    expect(t.prompts).toHaveLength(1);
    expect(t.items()).toHaveLength(1);
  });

  it("waits for a reset exactly at the default 6 hour cap", async () => {
    const t = setup([resetIn(6 * HOUR)]);
    await t.say("Plan it");
    expect(t.items()).toEqual([]);
    expect(t.lead().rateLimitedUntil).toBe(START + 6 * HOUR);
  });

  it("does not resume a moment before the reset time", async () => {
    const t = setup([resetIn(HOUR)]);
    await t.say("Plan it");
    await t.advance(HOUR - 1);
    expect(t.prompts).toHaveLength(1);
    await t.advance(1);
    expect(t.prompts).toHaveLength(2);
    expect(t.prompts[1]).toMatch(/rate limit has reset/i);
    expect(t.lead().rateLimitedUntil ?? null).toBeNull();
  });

  it("keeps mail that arrives while waiting for the resumed turn, and starts no turn for it", async () => {
    const t = setup([resetIn(HOUR)]);
    await t.say("Plan it");
    await t.say("Also, use blue");
    expect(t.prompts).toHaveLength(1);
    await t.advance(HOUR);
    expect(t.prompts).toHaveLength(2);
    expect(t.prompts[1]).toContain("Also, use blue");
  });

  it("starts no turn after a stop, even when the reset time passes", async () => {
    const t = setup([resetIn(HOUR)]);
    await t.say("Plan it");
    t.orchestrator.stop();
    await t.advance(2 * HOUR);
    expect(t.prompts).toHaveLength(1);
    expect(t.timers()).toBe(0);
  });

  it("asks only once when limited with no readable time twice in a row", async () => {
    const t = setup([{}, {}]);
    await t.say("Plan it");
    await t.say("Try again");
    expect(t.items().filter((i) => i.question.includes("rate limit"))).toHaveLength(1);
  });

  it("gives up waiting and asks after the limit keeps coming back at a past reset time", async () => {
    const t = setup(Array.from({ length: 12 }, () => resetIn(-HOUR)));
    await t.say("Plan it");
    for (let i = 0; i < 12 && t.lead().rateLimitedUntil != null; i++) await t.advance(HOUR);
    expect(t.lead().rateLimitedUntil ?? null).toBeNull();
    expect(t.items()).toHaveLength(1);
    expect(t.prompts.length).toBeLessThanOrEqual(7);
  });
});

describe("rate limit planning (QA)", () => {
  const cap = 6 * HOUR;
  const now = START;

  it("takes a past reset's fifth hit as a wait and the sixth as a question", () => {
    expect(planRateLimit({ resetsAt: now - 1 }, now, cap, 5).kind).toBe("wait");
    expect(planRateLimit({ resetsAt: now - 1 }, now, cap, 6)).toEqual({ kind: "ask", reason: "still_limited" });
  });

  it("caps the backoff at 30 minutes", () => {
    const plan = planRateLimit({ resetsAt: now + 1000 }, now, cap, 10);
    expect(plan).toEqual({ kind: "wait", until: now + 30 * 60_000 });
  });

  it("never waits less than a minute, and otherwise waits for the reset", () => {
    expect(planRateLimit({ resetsAt: now + 1000 }, now, cap, 1)).toEqual({ kind: "wait", until: now + 60_000 });
    expect(planRateLimit({ resetsAt: now + HOUR }, now, cap, 1)).toEqual({ kind: "wait", until: now + HOUR });
  });

  it("reads seconds and milliseconds, and nothing from zero, negative, NaN or Infinity", () => {
    expect(resetTimeMs({ resetsAt: 1_800_000_000 })).toBe(1_800_000_000_000);
    expect(resetTimeMs({ resetsAt: 1_800_000_000_000 })).toBe(1_800_000_000_000);
    for (const resetsAt of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(resetTimeMs({ resetsAt })).toBeNull();
  });

  it("says an agent is waiting only while it has a resume time", () => {
    expect(waitingOnRateLimit({ rateLimitedUntil: START })).toBe(true);
    expect(waitingOnRateLimit({ rateLimitedUntil: null })).toBe(false);
    expect(waitingOnRateLimit({})).toBe(false);
  });
});

describe("config cap (QA)", () => {
  const parse = (v: unknown) => configSchema.safeParse({ rateLimitMaxWaitHours: v }).success;
  it("accepts a positive number of hours and refuses zero, negatives and text", () => {
    expect(parse(1)).toBe(true);
    expect(parse(0.5)).toBe(true);
    expect(parse(0)).toBe(false);
    expect(parse(-1)).toBe(false);
    expect(parse("6")).toBe(false);
  });
  it("defaults to 6", () => {
    const parsed = configSchema.safeParse({});
    expect(parsed.success && parsed.data.rateLimitMaxWaitHours).toBe(6);
  });
});

describe("stream-json rate limits (QA)", () => {
  const feed = (lines: object[]) => {
    const parser = new StreamParser();
    return lines.flatMap((l) => parser.feed(JSON.stringify(l)));
  };
  const limitedAssistant = { type: "assistant", error: "rate_limit", message: { content: [{ type: "text", text: "limit" }] } };
  const failed = { type: "result", subtype: "success", is_error: true, result: "You've hit your limit", total_cost_usd: 0 };

  it("marks a limited turn with no reset time when no event came first", () => {
    const events = feed([limitedAssistant, failed]);
    expect(events).toContainEqual(expect.objectContaining({ type: "error", rateLimit: {} }));
  });

  it("ignores a warning event's reset time", () => {
    const events = feed([{ type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", resetsAt: 1_800_000_000 } }, limitedAssistant, failed]);
    expect(events).toContainEqual(expect.objectContaining({ type: "error", rateLimit: {} }));
  });

  it("does not call a failure a rate limit just because an event was rejected", () => {
    const events = feed([
      { type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1_800_000_000 } },
      { type: "assistant", message: { content: [{ type: "text", text: "hi" }] } },
      failed,
    ]);
    const error = events.find((e) => e.type === "error") as { rateLimit?: unknown } | undefined;
    expect(error?.rateLimit).toBeUndefined();
  });

  it("does not carry a rate limit into a later ordinary failure", () => {
    const parser = new StreamParser();
    for (const l of [limitedAssistant, failed]) parser.feed(JSON.stringify(l));
    const events = [{ type: "assistant", message: { content: [{ type: "text", text: "ok" }] } }, failed].flatMap((l) => parser.feed(JSON.stringify(l)));
    const error = events.find((e) => e.type === "error") as { rateLimit?: unknown } | undefined;
    expect(error?.rateLimit).toBeUndefined();
  });
});
