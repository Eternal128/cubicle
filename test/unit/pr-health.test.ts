import { describe, expect, it } from "vitest";
import { planMarkdown } from "../../src/server/core/plan.js";
import { checkOutsideReason, checksNotice, conflictsNotice, newProblems, samePr, withReadiness } from "../../src/server/core/pr-health.js";
import { initialState } from "../../src/server/core/team.js";
import { parseChecks, parseHealth } from "../../src/server/workspace/git.js";
import type { Task } from "../../src/shared/types.js";

const healthy = { review: "none", checks: "passing", failing: [], conflicts: false } as const;

describe("reading a PR's health from gh", () => {
  it("maps the review decision, checks and conflicts", () => {
    expect(
      parseHealth({
        reviewDecision: "CHANGES_REQUESTED",
        mergeable: "CONFLICTING",
        statusCheckRollup: [
          { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "FAILURE" },
          { __typename: "CheckRun", name: "lint", status: "COMPLETED", conclusion: "SUCCESS" },
          { __typename: "StatusContext", context: "vercel", state: "ERROR" },
        ],
      }),
    ).toEqual({ review: "changes_requested", checks: "failing", failing: ["test", "vercel"], conflicts: true });
  });

  it("says pending while checks run, and none when there are none", () => {
    expect(parseHealth({ reviewDecision: "REVIEW_REQUIRED", mergeable: "MERGEABLE", statusCheckRollup: [{ name: "ci", status: "IN_PROGRESS" }] })).toMatchObject({
      review: "pending",
      checks: "pending",
    });
    expect(parseHealth({ reviewDecision: "", statusCheckRollup: null })).toEqual({ review: "none", checks: "none", failing: [], conflicts: false });
    expect(parseHealth(null).checks).toBe("none");
  });
});

describe("what Cubicle does with it", () => {
  it("is ready only with no conflicts, green checks and an approval (or no review needed)", () => {
    expect(withReadiness(healthy).ready).toBe(true);
    expect(withReadiness({ ...healthy, review: "approved" }).ready).toBe(true);
    expect(withReadiness({ ...healthy, review: "pending" }).ready).toBe(false);
    expect(withReadiness({ ...healthy, checks: "pending" }).ready).toBe(false);
    expect(withReadiness({ ...healthy, checks: "failing", failing: ["x"] }).ready).toBe(false);
    expect(withReadiness({ ...healthy, conflicts: true }).ready).toBe(false);
  });

  it("flags each new problem once", () => {
    const ok = withReadiness(healthy);
    const red = withReadiness({ ...healthy, checks: "failing", failing: ["test"] });
    const tangled = withReadiness({ ...healthy, conflicts: true });
    expect(newProblems(ok, red)).toEqual(["checks"]);
    expect(newProblems(red, red)).toEqual([]);
    expect(newProblems(undefined, tangled)).toEqual(["conflicts"]);
    expect(samePr(red, withReadiness({ ...healthy, checks: "failing", failing: ["test"] }))).toBe(true);
    expect(samePr(undefined, ok)).toBe(false);
  });

  it("tells the author what failed and what to do", () => {
    const task = { id: "task_1", title: "Add search", branch: "feat/add-search", prUrl: "https://github.com/o/r/pull/4" };
    expect(checksNotice(task, ["test (22)"])).toMatch(/^CI is failing on PR #4 for task_1 "Add search": test \(22\)\.[\s\S]*open_pull_request again/);
    expect(checksNotice(task, ["test (22)"])).toMatch(/1\. Call get_pr_checks first[\s\S]*what failed and why/);
    expect(conflictsNotice(task, ["src/a.ts"], "main")).toMatch(/has merge conflicts with main[\s\S]*- src\/a\.ts[\s\S]*<<<<<<</);
    expect(conflictsNotice(task, [], "main")).toMatch(/went cleanly/);
  });
});

// What gh pr view --json statusCheckRollup really returns for Vercel's limit: no description at all.
const vercelAsGhSaysIt = {
  __typename: "StatusContext",
  context: "Vercel",
  startedAt: "2026-12-03T12:20:36Z",
  state: "FAILURE",
  targetUrl: "https://vercel.com/eternal128s-projects?upgradeToPro=build-rate-limit",
};
// The same kind of status with its description, as the commit status API gives it.
const vercel = {
  __typename: "StatusContext",
  context: "Vercel",
  state: "FAILURE",
  description: 'Resource is limited - try again in 24 hours (more than 100, code: "api-deployments-free-per-day").',
  targetUrl: "https://vercel.com/docs/limits",
};
const testJob = { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://github.com/o/r/actions/runs/1/job/2" };
const status = (description: string) => ({ context: "ci", state: "FAILURE", description });

describe("a check that failed for a reason outside the code", () => {
  it("knows Vercel's deploy limit from what gh really returns", () => {
    expect(checkOutsideReason(vercelAsGhSaysIt)).toBe("the service's deploy limit was reached");
    expect(parseHealth({ statusCheckRollup: [vercelAsGhSaysIt] })).toMatchObject({ checks: "none", outside: [{ name: "Vercel" }] });
    expect(checkOutsideReason({ ...vercelAsGhSaysIt, targetUrl: "https://vercel.com/eternal128s-projects/app/deployments/1" })).toBeNull();
  });

  it("counts a build that ran out of time as the code's", () => {
    expect(checkOutsideReason(status("Build was canceled because it exceeded the maximum duration"))).toBeNull();
    expect(checkOutsideReason(status("Deployment timed out"))).toBeNull();
  });

  it("counts a check gh returned in a shape it can't read as failed", () => {
    expect(parseHealth({ statusCheckRollup: [null] }).checks).toBe("failing");
  });

  it("knows Vercel's daily deploy limit", () => {
    expect(checkOutsideReason(vercel)).toBe("the service's deploy limit was reached");
    expect(checkOutsideReason({ ...vercel, description: "Resource is limited - try again in 24 hours" })).toBe("the service's deploy limit was reached");
    expect(checkOutsideReason({ ...vercel, description: "", targetUrl: "https://vercel.com/x?code=api-deployments-free-per-day" })).not.toBeNull();
  });

  it("treats a failed GitHub Actions test job as the code's", () => {
    expect(checkOutsideReason(testJob)).toBeNull();
  });

  it.each([
    ["API rate limit exceeded for this account", "the service's rate limit was hit"],
    ["Deployment rate limited, retry in 24 hours", "the service's rate limit was hit"],
    ["Monthly quota exceeded", "the service's quota or plan limit was reached"],
    ["You have reached your usage limit", "the service's quota or plan limit was reached"],
    ["Canceled by Ignored Build Step", "the service cancelled the check"],
    ["Deployment was skipped", "the service skipped the check"],
  ])("knows %j", (description, reason) => {
    expect(checkOutsideReason(status(description))).toBe(reason);
  });

  it.each([
    "",
    "Deployment has failed",
    "2 tests failed: rate limit exceeded",
    "Bundle size quota exceeded",
    "should reject when the rate limit is exceeded",
    "3 skipped, 1 failed",
    "Add a rate limit to the API",
  ])("blames the code when unsure: %j", (description) => {
    expect(checkOutsideReason(status(description))).toBeNull();
  });

  it("blames the code for a check run, even a cancelled one, and for a status with no text", () => {
    expect(checkOutsideReason({ ...testJob, conclusion: "CANCELLED" })).toBeNull();
    expect(checkOutsideReason({ context: "ci", state: "FAILURE" })).toBeNull();
  });

  it("counts it as not run, so the other checks decide", () => {
    const health = parseHealth({ statusCheckRollup: [vercel, { ...testJob, conclusion: "SUCCESS" }] });
    expect(health).toMatchObject({ checks: "passing", failing: [], outside: [{ name: "Vercel", reason: "the service's deploy limit was reached" }] });
    expect(withReadiness(health).ready).toBe(true);
    expect(parseHealth({ statusCheckRollup: [vercel] })).toMatchObject({ checks: "none", failing: [] });
    expect(parseHealth({ statusCheckRollup: [vercel, { name: "test", status: "IN_PROGRESS" }] }).checks).toBe("pending");
    expect(parseHealth({ statusCheckRollup: [vercel, testJob] })).toMatchObject({ checks: "failing", failing: ["test"] });
  });

  it("keeps a failure it can't read as a failure", () => {
    expect(parseHealth({ statusCheckRollup: [{ context: "ci", state: "ERROR", description: 42 }] })).toMatchObject({ checks: "failing", failing: ["ci"] });
  });

  it("notices when it appears or clears, including on a task saved without the field", () => {
    const saved = withReadiness(healthy);
    const limited = withReadiness({ ...healthy, outside: [{ name: "Vercel", reason: "r" }] });
    expect(saved.outside).toBeUndefined();
    expect(samePr(saved, limited)).toBe(false);
    expect(samePr(limited, saved)).toBe(false);
    expect(samePr(saved, withReadiness(healthy))).toBe(true);
  });
});

describe("the plan file", () => {
  it("lists tasks by status with who, branch, PR and what they wait for", () => {
    const state = initialState("acme", 2, false);
    const t = (over: Partial<Task>): Task => ({ id: "t", title: "T", description: "", status: "backlog", assigneeId: null, branch: null, prUrl: null, note: null, createdAt: 1, updatedAt: 1, ...over });
    const md = planMarkdown({
      ...state,
      tasks: [
        t({ id: "a", title: "Add search", status: "review", assigneeId: "ada", branch: "feat/add-search", prUrl: "https://x/pull/1", pr: { ...healthy, ready: true } }),
        t({ id: "b", title: "Add filters", dependsOn: ["a"] }),
      ],
    });
    expect(md).toContain("# Plan for acme");
    expect(md).toContain("## Backlog (1)\n\n- [ ] **Add filters** · waits for \"Add search\"");
    expect(md).toContain("- [ ] **Add search** · Ada · `feat/add-search` · [PR](https://x/pull/1) · ready to merge");
    expect(planMarkdown({ ...state, tasks: [] })).toContain("No tasks yet.");
  });
});

describe("parseChecks", () => {
  it("maps check runs and status contexts, keeping a context's description", () => {
    const checks4 = { context: "Vercel", state: "FAILURE", description: "Deployment rate limited — retry in 24 hours" };
    const checks = parseChecks({
      statusCheckRollup: [
        { name: "test (22)", status: "COMPLETED", conclusion: "SUCCESS" },
        { name: "lint", status: "IN_PROGRESS", conclusion: "" },
        { name: "build", status: "COMPLETED", conclusion: "FAILURE" },
        { context: "Vercel", state: "FAILURE", description: "Deployment rate limited — retry in 24 hours" },
        { context: "other", state: "EXPECTED" },
        { name: "odd", status: "COMPLETED", conclusion: "SOMETHING_NEW" },
      ],
    });
    const plain = { description: null, url: null, outside: null };
    expect(checks).toEqual([
      { name: "test (22)", state: "passing", ...plain },
      { name: "lint", state: "pending", ...plain },
      { name: "build", state: "failing", ...plain },
      // Read the same way as parseHealth: this one failed outside the code.
      { name: "Vercel", state: "failing", description: "Deployment rate limited — retry in 24 hours", url: null, outside: parseHealth({ statusCheckRollup: [checks4] }).outside![0]!.reason },
      { name: "other", state: "pending", ...plain },
      { name: "odd", state: "pending", ...plain },
    ]);
  });

  it("copes with missing, null and malformed rollups", () => {
    expect(parseChecks({})).toEqual([]);
    expect(parseChecks(null)).toEqual([]);
    expect(parseChecks({ statusCheckRollup: null })).toEqual([]);
    expect(parseChecks({ statusCheckRollup: "nope" })).toEqual([]);
    // An entry that can't be read at all counts as failing, as in parseHealth: never as a pass.
    expect(parseChecks({ statusCheckRollup: [7, null, { name: 5, state: "SUCCESS" }] })).toEqual([
      { name: "a check", state: "failing", description: null, url: null, outside: null },
      { name: "a check", state: "failing", description: null, url: null, outside: null },
      { name: "a check", state: "passing", description: null, url: null, outside: null },
    ]);
    expect(parseHealth({ statusCheckRollup: [7] }).checks).toBe("failing");
  });

  it("agrees with parseHealth about what is failing", () => {
    const rollup = { statusCheckRollup: [{ name: "a", status: "COMPLETED", conclusion: "TIMED_OUT" }, { context: "v", state: "ERROR" }] };
    expect(parseChecks(rollup).map((c) => c.state)).toEqual(["failing", "failing"]);
    expect(parseHealth(rollup)).toMatchObject({ checks: "failing", failing: ["a", "v"] });
  });
});
