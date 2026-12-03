// QA: checks that fail outside the code. Edge cases beyond the builder's tests.
import { describe, expect, it } from "vitest";
import { checkOutsideReason, newProblems, samePr, withReadiness } from "../../src/server/core/pr-health.js";
import { parseHealth } from "../../src/server/workspace/git.js";

const vercelText = 'Resource is limited - try again in 24 hours (more than 100, code: "api-deployments-free-per-day").';
const vercel = { __typename: "StatusContext", context: "Vercel", state: "FAILURE", description: vercelText, targetUrl: "https://vercel.com/docs/limits" };
const job = (name: string, conclusion: string) => ({ __typename: "CheckRun", name, status: "COMPLETED", conclusion });
const status = (description?: string, state = "FAILURE") => ({ context: "ci", state, ...(description === undefined ? {} : { description }) });

describe("classifying a failed check", () => {
  it("classifies the exact Vercel message as outside, in any letter case", () => {
    expect(checkOutsideReason({ context: "Vercel", description: vercelText })).toBe("the service's deploy limit was reached");
    expect(checkOutsideReason({ context: "Vercel", description: vercelText.toUpperCase() })).not.toBeNull();
  });

  it("never calls a CheckRun outside, even when it carries limit wording", () => {
    expect(checkOutsideReason({ description: "rate limit exceeded" })).toBeNull();
    expect(checkOutsideReason({})).toBeNull();
  });

  it("treats whitespace-only and missing text as the code's", () => {
    expect(checkOutsideReason({ context: "ci", description: "   " })).toBeNull();
    expect(checkOutsideReason({ context: "ci" })).toBeNull();
  });

  it.each(["rate limit exceeded", "Rate limit exceeded", "quota exceeded", "Usage limit reached", "Plan limit reached", "Too many requests"])(
    "knows generic wording %j",
    (text) => {
      expect(checkOutsideReason(status(text))).not.toBeNull();
    },
  );

  it.each(["Build failed", "Tests failed", "Type error in src/a.ts", "Command \"npm run build\" exited with 1", "Coverage below threshold", "limit"])(
    "keeps %j with the code",
    (text) => {
      expect(checkOutsideReason(status(text))).toBeNull();
    },
  );

  it("tells a cancelled status from a skipped one", () => {
    expect(checkOutsideReason(status("Cancelled"))).toBe("the service cancelled the check");
    expect(checkOutsideReason(status("Skipped"))).toBe("the service skipped the check");
  });
});

describe("reading the rollup", () => {
  it("lists every outside failure with its name, and the real ones as failing", () => {
    const health = parseHealth({
      statusCheckRollup: [vercel, { context: "Netlify", state: "FAILURE", description: "Rate limit exceeded" }, job("test", "FAILURE"), job("build", "SUCCESS")],
    });
    expect(health.outside?.map((o) => o.name)).toEqual(["Vercel", "Netlify"]);
    expect(health.failing).toEqual(["test"]);
    expect(health.checks).toBe("failing");
  });

  it("leaves `outside` out when nothing failed outside", () => {
    expect("outside" in parseHealth({ statusCheckRollup: [job("test", "FAILURE")] })).toBe(false);
    expect("outside" in parseHealth({ statusCheckRollup: [] })).toBe(false);
    expect("outside" in parseHealth(undefined)).toBe(false);
  });

  it("does not list a passing or pending status that happens to mention a limit", () => {
    const health = parseHealth({ statusCheckRollup: [{ ...vercel, state: "SUCCESS" }, { ...vercel, context: "V2", state: "PENDING" }] });
    expect(health.outside).toBeUndefined();
    expect(health.checks).toBe("pending");
  });

  it("is ready to merge when the only failure is outside and the rest pass", () => {
    const health = parseHealth({ reviewDecision: "APPROVED", mergeable: "MERGEABLE", statusCheckRollup: [vercel, job("test", "SUCCESS"), job("build", "SUCCESS")] });
    expect(withReadiness(health).ready).toBe(true);
  });

  it("is not ready when an outside failure sits beside a real one", () => {
    expect(withReadiness(parseHealth({ statusCheckRollup: [vercel, job("test", "FAILURE")] })).ready).toBe(false);
  });

  it("keeps a real failure a failure when its description is unreadable or empty", () => {
    expect(parseHealth({ statusCheckRollup: [status("")] })).toMatchObject({ checks: "failing", failing: ["ci"] });
    expect(parseHealth({ statusCheckRollup: [status(undefined, "ERROR")] })).toMatchObject({ checks: "failing", failing: ["ci"] });
  });

  it("keeps cancelled, timed out and action-required runs failing as before", () => {
    for (const c of ["CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"]) {
      expect(parseHealth({ statusCheckRollup: [job("test", c)] })).toMatchObject({ checks: "failing", failing: ["test"] });
    }
  });
});

describe("sending back", () => {
  const base = { review: "none", conflicts: false } as const;
  const outsideOnly = withReadiness({ ...base, checks: "none", failing: [], outside: [{ name: "Vercel", reason: "r" }] });
  const real = withReadiness({ ...base, checks: "failing", failing: ["test"] });
  const ok = withReadiness({ ...base, checks: "passing", failing: [] });

  it("does not send back a PR whose only failure is outside", () => {
    expect(newProblems(undefined, outsideOnly)).toEqual([]);
    expect(newProblems(ok, outsideOnly)).toEqual([]);
  });

  it("sends back once when a real failure appears beside an outside one", () => {
    const both = withReadiness({ ...base, checks: "failing", failing: ["test"], outside: [{ name: "Vercel", reason: "r" }] });
    expect(newProblems(outsideOnly, both)).toEqual(["checks"]);
    expect(newProblems(both, both)).toEqual([]);
  });

  it("sends back when an outside failure turns into a real one", () => {
    const flipped = withReadiness({ ...base, checks: "failing", failing: ["Vercel"] });
    expect(newProblems(outsideOnly, flipped)).toEqual(["checks"]);
  });

  it("treats a saved status without `outside` like one with none", () => {
    const saved = { ...ok };
    delete (saved as { outside?: unknown }).outside;
    expect(samePr(saved, withReadiness({ ...base, checks: "passing", failing: [], outside: [] }))).toBe(true);
    expect(newProblems(saved, real)).toEqual(["checks"]);
  });
});
