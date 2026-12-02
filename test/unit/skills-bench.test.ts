// The skills benchmark's measures that read text: who loaded which skill and
// how often work went back (from the office's log), and the shape of a change
// and any bar it lowered (from its diff). The part that runs tests is in
// test/integration/skills-bench.test.ts.
import { describe, expect, it } from "vitest";
// @ts-expect-error: plain .mjs, no types
import { addedLines, diffShape, mutantsFor, sample, teamActivity } from "../../bench/gates/measures.mjs";

const agents = [
  { id: "lead", role: "lead", turns: 3, costUsd: 0.5 },
  { id: "ada", role: "worker", turns: 4, costUsd: 0.4 },
  { id: "margaret", role: "qa", turns: 2, costUsd: 0.2 },
];
const tool = (agentId: string, text: string) => ({ id: `${agentId}-${text}`, agentId, kind: "tool", text, at: 0 });

describe("teamActivity", () => {
  it("counts skill loads by role, and every PR after a task's first as a send-back", () => {
    const log = [
      tool("lead", "Reading the planning and task breakdown skill"),
      tool("ada", "Reading the incremental implementation skill"),
      tool("ada", "Opening a pull request"),
      tool("margaret", "Reading the test engineering skill"),
      { ...tool("ada", "Opening a pull request"), id: "second" },
      { id: "t", agentId: "ada", kind: "text", text: "Reading the code skill", at: 0 },
    ];
    expect(teamActivity(log, agents, 1)).toEqual({
      skillLoads: { lead: ["planning and task breakdown"], worker: ["incremental implementation"], qa: ["test engineering"] },
      prOpens: 2,
      sendBacks: 1,
      builderTurns: 4,
      costByRole: { lead: 0.5, worker: 0.4, qa: 0.2 },
    });
  });

  it("never counts a negative send-back when a task opened no PR", () => {
    expect(teamActivity([], agents, 2).sendBacks).toBe(0);
  });
});

describe("diffShape", () => {
  it("splits code from tests and ignores Cubicle's own files", () => {
    const numstat = ["10\t2\tsrc/app.mjs", "30\t0\ttest/coupon.test.mjs", "1\t1\t.cubicle/config.json"].join("\n");
    expect(diffShape(numstat, "")).toEqual({ files: 2, srcLines: 12, testLines: 30, testFiles: ["test/coupon.test.mjs"], lowered: [] });
  });

  it("finds a bar lowered in added lines only, and deleted tests", () => {
    const patch = [
      "+++ b/test/app.test.mjs",
      '+test.skip("applies the code once", () => {});',
      "-// @ts-ignore was here before",
      "+  // eslint-disable-next-line no-unused-vars",
      "+  try { load(); } catch {}",
      '+test("a real test", () => {});',
    ].join("\n");
    const shape = diffShape("1\t0\ttest/app.test.mjs\n0\t20\ttest/old.test.mjs", patch, ["test/old.test.mjs"]);
    expect(shape.lowered).toEqual([
      'a skipped or focused test: test.skip("applies the code once", () => {});',
      "a silenced checker: // eslint-disable-next-line no-unused-vars",
      "an empty catch: try { load(); } catch {}",
      "a deleted test file: test/old.test.mjs",
    ]);
    expect(shape.testFiles).toEqual(["test/app.test.mjs"]);
  });
});

describe("mutants", () => {
  const patch = [
    "+++ b/src/app.mjs",
    "@@ -10,0 +11,5 @@",
    "+  if (cart.percentOff === 10 && ok) return cart;",
    "+  cart.percentOff = 10;",
    '+  const label = `<p>${total > 5 ? "big" : "small"}</p>`;',
    "+  // a comment",
    '+import { x } from "./x.mjs";',
    "+++ b/test/app.test.mjs",
    "@@ -1,0 +2,1 @@",
    "+  assert.equal(a === b, true);",
  ].join("\n");

  it("reads each added line with its new line number", () => {
    expect(addedLines(patch)["src/app.mjs"]!.map((l: { line: number }) => l.line)).toEqual([11, 12, 13, 14, 15]);
  });

  it("breaks logic, deletes statements, and leaves tests, comments, imports and text alone", () => {
    expect(mutantsFor(addedLines(patch)).map((m: { line: number; what: string; to: string }) => [m.line, m.what, m.to.trim()])).toEqual([
      [11, "=== to !==", "if (cart.percentOff !== 10 && ok) return cart;"],
      [12, "a number + 1", "cart.percentOff = 11;"],
      [12, "delete the line", ""],
    ]);
  });

  it("samples evenly across a long change", () => {
    expect(sample([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3)).toEqual([1, 4, 7]);
    expect(sample([1, 2], 5)).toEqual([1, 2]);
  });
});
