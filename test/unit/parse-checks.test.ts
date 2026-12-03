import { describe, expect, it } from "vitest";
import { parseChecks, parseHealth } from "../../src/server/workspace/git.js";

describe("parseChecks edge cases", () => {
  it("returns no checks for an empty rollup", () => {
    expect(parseChecks({ statusCheckRollup: [] })).toEqual([]);
  });

  it("treats unknown states and statuses as pending", () => {
    expect(parseChecks({ statusCheckRollup: [{ context: "x", state: "WEIRD" }, { name: "y", status: "QUEUED" }, { name: "z" }] }).map((c) => c.state)).toEqual(["pending", "pending", "pending"]);
  });

  it("maps neutral and skipped conclusions to passing", () => {
    expect(parseChecks({ statusCheckRollup: [{ name: "a", status: "COMPLETED", conclusion: "NEUTRAL" }, { name: "b", status: "COMPLETED", conclusion: "SKIPPED" }] }).map((c) => c.state)).toEqual(["passing", "passing"]);
  });

  it("maps every failing conclusion to failing", () => {
    const conclusions = ["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"];
    const out = parseChecks({ statusCheckRollup: conclusions.map((conclusion, i) => ({ name: `c${i}`, status: "COMPLETED", conclusion })) });
    expect(out.every((c) => c.state === "failing")).toBe(true);
  });

  it("keeps a blank description as null and trims a real one", () => {
    const out = parseChecks({ statusCheckRollup: [{ context: "a", state: "SUCCESS", description: "   " }, { context: "b", state: "SUCCESS", description: " Ready " }] });
    expect(out.map((c) => c.description)).toEqual([null, "Ready"]);
  });

  it("ignores unknown extra fields", () => {
    expect(parseChecks({ statusCheckRollup: [{ name: "a", status: "COMPLETED", conclusion: "SUCCESS", __typename: "CheckRun", detailsUrl: "u" }] })).toEqual([{ name: "a", state: "passing", description: null }]);
  });

  it("falls back to a placeholder name when none is given", () => {
    expect(parseChecks({ statusCheckRollup: [{ state: "SUCCESS" }] })[0]!.name).toBe("a check");
  });

  it("agrees with parseHealth on pending", () => {
    const rollup = { statusCheckRollup: [{ name: "a", status: "IN_PROGRESS" }, { context: "v", state: "SUCCESS" }] };
    expect(parseChecks(rollup).map((c) => c.state)).toEqual(["pending", "passing"]);
    expect(parseHealth(rollup).checks).toBe("pending");
  });
});
