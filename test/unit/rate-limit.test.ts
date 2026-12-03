import { describe, expect, it } from "vitest";
import { planRateLimit, resetTimeMs } from "../../src/server/core/rate-limit.js";
import { StreamParser } from "../../src/server/runtime/stream-parser.js";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const plan = (resetsAt: number | undefined, hits = 1) => planRateLimit({ resetsAt }, NOW, 6 * HOUR, hits);

describe("reset time", () => {
  it("reads Unix seconds and milliseconds", () => {
    expect(resetTimeMs({ resetsAt: NOW / 1000 + 60 })).toBe(NOW + 60_000);
    expect(resetTimeMs({ resetsAt: NOW + 60_000 })).toBe(NOW + 60_000);
  });

  it("can't read a missing or nonsense time", () => {
    for (const resetsAt of [undefined, 0, -5, Number.NaN]) expect(resetTimeMs({ resetsAt })).toBeNull();
    expect(plan(undefined)).toEqual({ kind: "ask", reason: "unknown" });
  });

  it("waits until a reset within the cap, and asks past it", () => {
    expect(plan(NOW + 2 * HOUR)).toEqual({ kind: "wait", until: NOW + 2 * HOUR });
    expect(plan(NOW + 7 * HOUR)).toEqual({ kind: "ask", reason: "too_far", resetsAt: NOW + 7 * HOUR });
  });

  it("backs off from a past reset, then gives up", () => {
    expect(plan(NOW - HOUR)).toEqual({ kind: "wait", until: NOW + 60_000 });
    expect(plan(NOW - HOUR, 3)).toEqual({ kind: "wait", until: NOW + 240_000 });
    expect(plan(NOW - HOUR, 6)).toEqual({ kind: "ask", reason: "still_limited" });
  });
});

describe("stream-json rate limits", () => {
  const event = (status: string, resetsAt?: number) => JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status, resetsAt } });
  const assistant = (error?: string) => JSON.stringify({ type: "assistant", ...(error ? { error } : {}), message: { content: [] } });
  const result = JSON.stringify({ type: "result", subtype: "success", is_error: true, result: "Limit" });
  const run = (...lines: string[]) => {
    const parser = new StreamParser();
    return lines.flatMap((l) => parser.feed(l)).find((e) => e.type === "error");
  };

  it("marks a limited turn with the rejected event's reset time", () => {
    expect(run(event("rejected", 123), assistant("rate_limit"), result)).toEqual({ type: "error", message: "Limit", rateLimit: { resetsAt: 123 } });
  });

  it("has no reset time without a rejected event that gives one", () => {
    for (const lines of [[], [event("allowed", 123)], [event("rejected")]]) {
      expect(run(...lines, assistant("rate_limit"), result)).toMatchObject({ rateLimit: {} });
      expect(run(...lines, assistant("rate_limit"), result)).not.toHaveProperty("rateLimit.resetsAt");
    }
  });

  it("leaves other errors, and API retries, as they were", () => {
    const retry = JSON.stringify({ type: "system", subtype: "api_retry", error: "rate_limit", retry_delay_ms: 5 });
    expect(run(retry, assistant("overloaded"), result)).toEqual({ type: "error", message: "Limit" });
    expect(run(event("rejected", 123), assistant("rate_limit"), assistant(), result)).toEqual({ type: "error", message: "Limit" });
  });
});
