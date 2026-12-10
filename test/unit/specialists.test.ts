import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import { hiredCheckers } from "../../src/server/core/team.js";
import { briefFor } from "../../src/server/core/prompts.js";
import { SKILL_KEYS } from "../../src/shared/skills.js";

// Every role must work in a way a generalist with the same tools wouldn't:
// these pin the habit each brief gives its specialist.
const team = initialState("acme", 5, false, undefined, hiredCheckers({}));
const ctx = { repoName: "acme", leadName: "Dr. Deadline", workers: team.agents.filter((a) => a.role === "worker"), cwd: "/repo" };
const bySkill = (skill: string) => team.agents.find((a) => a.role === "worker" && a.skill === skill)!;
const byRole = (role: string) => team.agents.find((a) => a.role === role)!;

describe("specialist builders", () => {
  it("gives the default five a different specialty each", () => {
    expect(new Set(ctx.workers.map((w) => w.skill))).toEqual(new Set(SKILL_KEYS));
  });

  it.each([
    ["backend", /Validate every input.*never read without a limit.*by calling its handler, not through a port.*migration and a note on how to undo it/s, ["api-and-interface-design"]],
    ["testing", /Leave the suite stronger.*no sleeps \(inject the clock\).*Run the new tests twice/s, ["test-engineering", "test-quality"]],
    ["devops", /Run every script and workflow step you add from a clean checkout.*Pin versions.*never put a secret in a file/s, ["ci-cd-and-automation", "release-readiness"]],
    ["docs", /Run every command you write.*nothing you say is untrue.*first working example on the first screen/s, ["documentation-and-adrs", "plain-writing"]],
  ])("tells the %s builder its own habit and loads its own skills on every task", (skill, habit, loads) => {
    const brief = briefFor(bySkill(skill), ctx);
    expect(brief).toMatch(habit);
    expect(brief).toMatch(new RegExp(`On every task, load ${loads.map((s) => `cubicle:${s}`).join(", then ")} in step 1`));
  });

  it("gives skill-free briefs no loads, but keeps the habit", () => {
    const brief = briefFor(bySkill("devops"), { ...ctx, skills: false });
    expect(brief).toContain("from a clean checkout");
    expect(brief).not.toContain("cubicle:");
  });
});

describe("specialist auditors", () => {
  it.each([
    ["security", /Your summary starts with the trust boundaries you traced/, /which third parties each page calls/],
    ["accessibility", /Your summary starts with the criteria you checked and which fail/, /skip link that lands on main.*2\.4\.11.*1\.4\.10/s],
    ["performance", /Your summary starts with the budget as the files show it/, /web fonts \(how many families and weights.*never lazy-loaded/s],
  ])("has the %s auditor sign each review with what only it checks", (role, signature, pages) => {
    const brief = briefFor(byRole(role), ctx);
    expect(brief).toMatch(signature);
    expect(brief).toMatch(pages);
  });
});
