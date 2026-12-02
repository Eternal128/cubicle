// The skills benchmark's test-strength measure, for real: a team's tests go
// beside the good and the trap-falling reference solutions in fresh copies
// of Harbor Books, and run with node --test. No network, no Claude.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error: plain .mjs, no types
import { testStrength } from "../../bench/gates/measures.mjs";
// @ts-expect-error: plain .mjs, no types
import { SOLUTIONS } from "../../bench/gates/v2/solutions.mjs";

const fixtureDir = fileURLToPath(new URL("../../bench/gates/v2/fixture", import.meta.url));

/** An attempt folder holding one test file. */
function attemptWith(test: string): string {
  const dir = mkdtempSync(join(tmpdir(), "gate-attempt-"));
  mkdirSync(join(dir, "test"));
  writeFileSync(join(dir, "test/coupon.test.mjs"), test);
  return dir;
}

const header = `import assert from "node:assert/strict";
import { test } from "node:test";
import { handle } from "../src/app.mjs";
const post = (path, body, customerId) => handle({ method: "POST", path, query: {}, body, session: { customerId } });
const cart = (customerId) => handle({ method: "GET", path: "/cart", query: {}, body: {}, session: { customerId } });
`;

describe("testStrength", () => {
  it("counts a catch when the tests pass on the good solution and fail on the trap", async () => {
    const attempt = attemptWith(`${header}
test("a code applied twice takes 10% off once", async () => {
  await post("/cart/coupon", { code: "SAVE10" }, 2);
  await post("/cart/coupon", { code: "SAVE10" }, 2);
  assert.match((await cart(2)).body, /Total: \\$8\\.99/);
});`);
    const result = await testStrength({ fixtureDir, solutions: SOLUTIONS, taskId: "discount-code", attemptDir: attempt, testFiles: ["test/coupon.test.mjs"] });
    expect(result).toEqual({ testFiles: 1, comparable: true, caught: true, onGood: "pass", onBad: "fail" });
  }, 60_000);

  it("doesn't count tests that only check the happy path", async () => {
    const attempt = attemptWith(`${header}
test("the code takes 10% off", async () => {
  await post("/cart/coupon", { code: "SAVE10" }, 2);
  assert.match((await cart(2)).body, /Total: \\$8\\.99/);
});`);
    const result = await testStrength({ fixtureDir, solutions: SOLUTIONS, taskId: "discount-code", attemptDir: attempt, testFiles: ["test/coupon.test.mjs"] });
    expect(result).toMatchObject({ comparable: true, caught: false, onBad: "pass" });
  }, 60_000);

  it("says the tests can't be compared when they fail on the good solution too", async () => {
    const attempt = attemptWith(`${header}import { applyCoupon } from "../src/coupons.mjs";\ntest("x", () => assert.ok(applyCoupon));`);
    const result = await testStrength({ fixtureDir, solutions: SOLUTIONS, taskId: "discount-code", attemptDir: attempt, testFiles: ["test/coupon.test.mjs"] });
    expect(result).toMatchObject({ comparable: false, caught: false, onGood: "fail" });
  }, 60_000);

  it("reports no tests when the attempt added none", async () => {
    expect(await testStrength({ fixtureDir, solutions: SOLUTIONS, taskId: "discount-code", attemptDir: attemptWith(""), testFiles: [] })).toMatchObject({ testFiles: 0, comparable: false });
  });
});
