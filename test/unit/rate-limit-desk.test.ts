import { describe, expect, it } from "vitest";
import { restingActivity, resumesAt, waitingOnRateLimit } from "../../src/server/core/rate-limit.js";

const UNTIL = 1_800_000_000_000;

describe("a rate-limited agent's desk", () => {
  it("says when it will resume", () => {
    expect(restingActivity({ rateLimitedUntil: UNTIL })).toBe(`Rate limited: resumes ${resumesAt(UNTIL)}`);
  });

  it("says nothing when the agent isn't rate limited", () => {
    expect(restingActivity({ rateLimitedUntil: null })).toBeNull();
    expect(restingActivity({ rateLimitedUntil: undefined })).toBeNull();
  });

  it("still says it for a resume time of 0 or in the past", () => {
    expect(restingActivity({ rateLimitedUntil: 1 })).toMatch(/^Rate limited: resumes /);
  });

  it("reports waiting on a rate limit only while a resume time is set", () => {
    expect(waitingOnRateLimit({ rateLimitedUntil: UNTIL })).toBe(true);
    expect(waitingOnRateLimit({ rateLimitedUntil: null })).toBe(false);
    expect(waitingOnRateLimit({ rateLimitedUntil: undefined })).toBe(false);
  });
});
