import { describe, expect, it } from "vitest";
import { planMarkdown } from "../../src/server/core/plan.js";
import { checksNotice, conflictsNotice, newProblems, samePr, withReadiness } from "../../src/server/core/pr-health.js";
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
    expect(checks).toEqual([
      { name: "test (22)", state: "passing", description: null },
      { name: "lint", state: "pending", description: null },
      { name: "build", state: "failing", description: null },
      { name: "Vercel", state: "failing", description: "Deployment rate limited — retry in 24 hours" },
      { name: "other", state: "pending", description: null },
      { name: "odd", state: "pending", description: null },
    ]);
  });

  it("copes with missing, null and malformed rollups", () => {
    expect(parseChecks({})).toEqual([]);
    expect(parseChecks(null)).toEqual([]);
    expect(parseChecks({ statusCheckRollup: null })).toEqual([]);
    expect(parseChecks({ statusCheckRollup: "nope" })).toEqual([]);
    expect(parseChecks({ statusCheckRollup: [7, null, { name: 5, state: "SUCCESS" }] })).toEqual([{ name: "a check", state: "passing", description: null }]);
  });

  it("agrees with parseHealth about what is failing", () => {
    const rollup = { statusCheckRollup: [{ name: "a", status: "COMPLETED", conclusion: "TIMED_OUT" }, { context: "v", state: "ERROR" }] };
    expect(parseChecks(rollup).map((c) => c.state)).toEqual(["failing", "failing"]);
    expect(parseHealth(rollup)).toMatchObject({ checks: "failing", failing: ["a", "v"] });
  });
});
