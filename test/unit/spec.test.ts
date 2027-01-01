import { describe, expect, it } from "vitest";
import {
  applyRiskFloor,
  checkBuildReport,
  checkRoute,
  inScopeText,
  isTestPath,
  missingRules,
  prSection,
  removedTests,
  riskSignals,
  safeRepoPath,
  specText, ownedAfter } from "../../src/server/core/spec.js";
import { parseNameStatus } from "../../src/server/workspace/git.js";
import type { TaskSpec } from "../../src/shared/types.js";

const spec = (over: Partial<TaskSpec> = {}): TaskSpec => ({
  goal: "Let people pick a theme",
  acceptance: ["A toggle in the header switches themes", "The choice survives a reload"],
  edgeCases: [],
  risk: "low",
  riskReasons: [],
  files: [],
  rules: [],
  ...over,
});

describe("the risk floor", () => {
  it("spots risky work by its words and by its files", () => {
    expect(riskSignals(["Add a login page"], []).map((s) => s.reason)).toEqual(["auth"]);
    expect(riskSignals(["Refund an order through Stripe"], []).map((s) => s.reason)).toEqual(["payments"]);
    expect(riskSignals([], ["db/migrations/004_add_users.sql"]).map((s) => s.reason)).toEqual(["data"]);
    expect(riskSignals([], [".github/workflows/ci.yml"]).map((s) => s.reason)).toEqual(["infra"]);
    expect(riskSignals([], ["src/auth/session.ts"]).map((s) => s.reason)).toEqual(["auth"]);
  });

  it("doesn't cry wolf at ordinary words", () => {
    expect(riskSignals(["Show a shipping estimate at checkout", "Use the design tokens", "Add a dark mode toggle"], ["src/cart/total.ts"])).toEqual([]);
  });

  it("reads a sign-in session as risky, but not a workshop's opening sessions", () => {
    expect(riskSignals(["All open sessions appear: Tuesday and Thursday 6 to 9 pm"], [])).toEqual([]);
    expect(riskSignals(["Expire the session cookie after 30 days"], []).map((s) => s.reason)).toEqual(["auth"]);
    expect(riskSignals(["Keep user sessions in Redis"], []).map((s) => s.reason)).toEqual(["auth"]);
    for (const text of ["Revoke all sessions on account delete", "Invalidate sessions on logout", "Add session management"]) {
      expect(riskSignals([text], []).map((s) => s.reason)).toEqual(["auth"]);
    }
  });

  it("ignores what the task leaves out of scope", () => {
    const description = [
      "Problem: first-timers can't tell when to come.",
      "Out of scope: booking forms, online payments or donations.",
      "  - a members' login - not needed yet",
      "Never: change README.md",
    ].join("\n");
    expect(riskSignals([description], [])).toEqual([]);
    expect(riskSignals(["Out of scope: refunds.\nAdd Stripe checkout"], []).map((s) => s.reason)).toEqual(["payments"]);
    expect(inScopeText("**Out of scope:**\n- login\nAfter: a page")).toBe("After: a page");
  });

  it("keeps in scope what follows the out-of-scope part", () => {
    const reasons = (text: string) => riskSignals([text], []).map((s) => s.reason);
    // A sibling bullet is back in scope.
    expect(reasons("- Context: members want a page.\n- Out of scope: email reminders.\n- Store each member's password hashed with bcrypt.")).toEqual(["auth"]);
    // A new label ends a heading's list, even as a bullet.
    expect(reasons("Out of scope:\n- reminders\n- Never: touch the Stripe billing code")).toEqual(["payments"]);
    // A plain line after a one-line label is in scope.
    expect(reasons("Out of scope: refunds.\n- Add Stripe checkout")).toEqual(["payments"]);
    // Blank lines straight after a heading are still part of it; the list below is out of scope.
    expect(reasons("Out of scope:\n\n- online payments\n- a members' login")).toEqual([]);
    // Nested lines under a bulleted label belong to it.
    expect(reasons("- Out of scope:\n  - payments\n  - sign-in\n- Add a search box")).toEqual([]);
  });

  it("raises a low-risk spec that looks risky, and says why", () => {
    const { spec: raised, raised: why } = applyRiskFloor(spec(), riskSignals(["Add a login page"], []));
    expect(raised).toMatchObject({ risk: "high", riskReasons: ["auth"] });
    expect(why).toBe('Raised to high risk: "login" (sign-in and access).');
    expect(raised.raisedBecause).toBe(why);
  });

  it("leaves honest specs alone, and adds reasons a high-risk spec missed", () => {
    expect(applyRiskFloor(spec(), []).raised).toBeNull();
    const high = applyRiskFloor(spec({ risk: "high", riskReasons: ["payments"] }), riskSignals(["login"], []));
    expect(high).toMatchObject({ raised: null, spec: { riskReasons: ["payments", "auth"] } });
  });
});

describe("spec checks", () => {
  it("finds quoted rules in AGENTS.md, ignoring case, spacing and Markdown", () => {
    const agents = "## Git rules\n- **Never** commit to `main` directly.\n- Branch names are feat/<name>.";
    expect(missingRules(["never commit to main   directly."], [agents])).toEqual([]);
    expect(missingRules(["Always use tabs"], [agents])).toEqual(["Always use tabs"]);
  });

  it("only takes paths inside the repo", () => {
    expect(safeRepoPath("src/app.ts")).toBe(true);
    expect(safeRepoPath("/etc/passwd")).toBe(false);
    expect(safeRepoPath("src/../../secrets")).toBe(false);
  });
});

describe("the build-done handoff", () => {
  const tested = { commands: ["npm test"] };
  const answer = (criterion: number, evidence = "theme.test.ts passes") => ({ criterion, met: true, evidence });

  it("needs every criterion answered once, with evidence, and how it was tested", () => {
    expect(checkBuildReport(spec(), { tested, criteria: [answer(1), answer(2)] })).toBeNull();
    expect(checkBuildReport(spec(), { tested: { commands: [] }, criteria: [answer(1), answer(2)] })).toMatch(/Say how you tested it/);
    expect(checkBuildReport(spec(), { tested: { commands: [], skipReason: "Copy change only" }, criteria: [answer(1), answer(2)] })).toBeNull();
    expect(checkBuildReport(spec(), { tested, criteria: [answer(1)] })).toBe(
      'Acceptance criterion 2 has no answer. For each one, say met or not met, with evidence: 2. "The choice survives a reload"',
    );
    expect(checkBuildReport(spec(), { tested, criteria: [answer(1), answer(1), answer(2)] })).toMatch(/criterion 1 is answered twice/);
    expect(checkBuildReport(spec(), { tested, criteria: [answer(1), answer(2), answer(3)] })).toMatch(/criterion 3 doesn't exist/);
    expect(checkBuildReport(spec(), { tested, criteria: [answer(1), answer(2, " ")] })).toMatch(/criterion 2 needs evidence/);
  });

  it("puts the checklist and how it was tested in the pull request", () => {
    const body = prSection(spec({ risk: "high", riskReasons: ["auth"], raisedBecause: "Raised to high risk: login." }), {
      summary: "",
      tested,
      criteria: [answer(1, "Header.tsx"), { criterion: 2, met: false, evidence: "Not done: needs a decision" }],
    });
    expect(body).toContain("- [x] A toggle in the header switches themes — Header.tsx");
    expect(body).toContain("- [ ] The choice survives a reload — Not done: needs a decision");
    expect(body).toContain("- `npm test`");
    expect(body).toContain("Risk: **high** (sign-in and access). Raised to high risk: login.");
  });

  it("shows the builder the criteria by number", () => {
    expect(specText(spec({ files: ["src/Header.tsx"] }))).toMatch(/1\. A toggle in the header switches themes\n2\. The choice survives a reload[\s\S]*Start with: src\/Header.tsx/);
  });
});

describe("checks after building", () => {
  it("gives every task QA and review, high-risk ones security too, and skips roles nobody's hired", () => {
    expect(checkRoute("low", new Set())).toEqual([
      { gate: "qa", status: "skipped" },
      { gate: "review", status: "skipped" },
    ]);
    expect(checkRoute("high", new Set(["qa"])).map((c) => `${c.gate}:${c.status}`)).toEqual(["qa:pending", "security:skipped", "review:skipped"]);
  });
});

describe("the base-branch test guard", () => {
  it("knows test files across languages", () => {
    for (const p of ["tests/cart.test.ts", "src/__tests__/a.js", "app/spec/user_spec.rb", "src/theme.spec.tsx", "test_math.py", "pkg/math_test.go", "e2e/home.spec.ts", "src/UserTest.java"]) {
      expect(isTestPath(p), p).toBe(true);
    }
    for (const p of ["src/testing-library.ts", "src/contest.ts", "README.md"]) expect(isTestPath(p), p).toBe(false);
  });

  it("flags deleted tests and tests moved out of a test path, not edits or moves within tests", () => {
    const changes = parseNameStatus(
      ["M", "tests/cart.test.ts", "D", "tests/old.test.ts", "R092", "tests/theme.test.ts", "src/theme-check.ts", "R100", "tests/a.test.ts", "tests/unit/a.test.ts", "A", "src/new.ts", ""].join("\0"),
    );
    expect(changes[2]).toEqual({ status: "R092", from: "tests/theme.test.ts", path: "src/theme-check.ts" });
    expect(removedTests(changes)).toEqual(["tests/old.test.ts", "tests/theme.test.ts → src/theme-check.ts"]);
  });
});

describe("which tests QA owns after a round", () => {
  it("drops what QA deleted or renamed away, keeps the rest, and adds what it wrote", () => {
    const before = { "test/a.test.ts": "a1", "test/b.test.ts": "b1", "test/c.test.ts": "c1" };
    const changes = [
      { status: "D", path: "test/a.test.ts" },
      { status: "R100", path: "test/b2.test.ts", from: "test/b.test.ts" },
      { status: "A", path: "test/d.test.ts" },
    ];
    expect(ownedAfter(before, changes, { "test/b2.test.ts": "b2", "test/d.test.ts": "d1" })).toEqual({
      "test/c.test.ts": "c1",
      "test/b2.test.ts": "b2",
      "test/d.test.ts": "d1",
    });
    expect(ownedAfter(undefined, [], { "test/x.test.ts": null })).toEqual({});
  });
});

