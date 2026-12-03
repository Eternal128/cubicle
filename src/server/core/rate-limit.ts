// What to do when a turn ends on a plan rate limit: read the reset time and
// decide whether to wait it out or ask the human. Pure: the caller passes the
// clock. The limit's shape is Claude Code's `rate_limit_info` (as typed by
// @anthropic-ai/claude-agent-sdk 0.3.335).
import type { Agent } from "../../shared/types.js";
import type { RateLimit } from "../runtime/types.js";

const MIN_WAIT_MS = 60_000;
const MAX_BACKOFF_MS = 30 * 60_000;
/** Limits in a row with an already-past reset time before the human is asked. */
const MAX_STALE_HITS = 5;

export type RateLimitPlan =
  | { kind: "wait"; until: number }
  | { kind: "ask"; reason: "unknown" | "still_limited" }
  | { kind: "ask"; reason: "too_far"; resetsAt: number };

/** The reset time in epoch milliseconds, or null if there's none to read. The unit isn't typed: small numbers are seconds. */
export function resetTimeMs({ resetsAt }: RateLimit): number | null {
  if (resetsAt === undefined || !Number.isFinite(resetsAt) || resetsAt <= 0) return null;
  return resetsAt < 1e12 ? resetsAt * 1000 : resetsAt;
}

/** `hits` counts the limited turns in a row, this one included. */
export function planRateLimit(limit: RateLimit, now: number, capMs: number, hits: number): RateLimitPlan {
  const resetsAt = resetTimeMs(limit);
  if (resetsAt === null) return { kind: "ask", reason: "unknown" };
  if (resetsAt - now > capMs) return { kind: "ask", reason: "too_far", resetsAt };
  if (resetsAt <= now && hits > MAX_STALE_HITS) return { kind: "ask", reason: "still_limited" };
  // Never retry at once, and back off if it keeps happening.
  const backoff = Math.min(MIN_WAIT_MS * 2 ** (hits - 1), MAX_BACKOFF_MS);
  return { kind: "wait", until: Math.max(resetsAt, now + backoff) };
}

/** True while an agent waits for a rate limit to reset: it isn't stalled, so don't nudge it. */
export function waitingOnRateLimit(agent: Pick<Agent, "rateLimitedUntil">): boolean {
  return agent.rateLimitedUntil != null;
}

export function resumesAt(until: number): string {
  return new Date(until).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
}

/** What a desk says between turns: when it will resume if rate limited, else nothing. Use it instead of null. */
export function restingActivity(agent: Pick<Agent, "rateLimitedUntil">): string | null {
  return agent.rateLimitedUntil != null ? `Rate limited: resumes ${resumesAt(agent.rateLimitedUntil)}` : null;
}
