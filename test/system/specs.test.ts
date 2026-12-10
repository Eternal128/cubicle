// Specs and handoffs through the real tool host, with the in-memory repo:
// Cubicle, not the agents, decides whether a task can move on.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
beforeEach(async () => {
  app = await demoApp();
  ws = app.workspace as MemoryWorkspace;
});
afterEach(() => app.close());

const base = { description: "Context.", goal: "Let people do the thing", acceptance: ["It does the thing", "It has a test"], risk: "low" as const };

describe("writing a spec", () => {
  it("makes a checked task ready to assign", async () => {
    const reply = await app.tools.createTask("lead", { ...base, title: "Add a dark mode toggle" });
    expect(reply).toMatch(/^Created task_\w+: "Add a dark mode toggle" \(low risk\)\. Its spec is checked/);
    expect(app.store.tasks()[0]).toMatchObject({ status: "spec_ready", spec: { risk: "low", acceptance: base.acceptance } });
  });

  it("raises a risky task to high risk, and says why", async () => {
    const reply = await app.tools.createTask("lead", { ...base, title: "Add a login page" });
    expect(reply).toMatch(/\(high risk\).*Raised to high risk: "login" \(sign-in and access\)\./);
    expect(app.store.tasks()[0]!.spec).toMatchObject({ risk: "high", riskReasons: ["auth"] });
  });

  it("refuses high risk without reasons, missing files, and rules that aren't in AGENTS.md", async () => {
    await expect(app.tools.createTask("lead", { ...base, title: "A", risk: "high" })).rejects.toThrow(/High risk needs riskReasons/);
    ws.files.set("src/app.ts", "");
    ws.files.set("AGENTS.md", "## Rules\n- Never commit to `main` directly.");
    await expect(app.tools.createTask("lead", { ...base, title: "B", files: ["src/nope.ts"] })).rejects.toThrow(/don't exist in the repo: src\/nope.ts/);
    await expect(app.tools.createTask("lead", { ...base, title: "C", rules: ["Use tabs"] })).rejects.toThrow(/aren't in AGENTS.md or CLAUDE.md: "Use tabs"/);
    await expect(app.tools.createTask("lead", { ...base, title: "D", files: ["src/app.ts"], rules: ["never commit to main directly"] })).resolves.toMatch(/Created/);
  });
});

describe("handing over a build", () => {
  async function building() {
    await app.tools.createTask("lead", { ...base, title: "Add a dark mode toggle" });
    const task = app.store.tasks()[0]!;
    await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    ws.commit(app.store.task(task.id)!.branch!, "Add dark mode toggle");
    return app.store.task(task.id)!;
  }
  const handoff = {
    title: "Add dark mode toggle",
    body: "Adds the toggle.",
    tested: { commands: ["npm test"] },
    criteria: [
      { criterion: 1, met: true, evidence: "Header.tsx" },
      { criterion: 2, met: true, evidence: "theme.test.ts" },
    ],
  };

  it("needs every acceptance criterion answered", async () => {
    await building();
    await expect(app.tools.openPullRequest("ada", { ...handoff, criteria: handoff.criteria.slice(0, 1) })).rejects.toThrow(/criterion 2 has no answer/);
  });

  it("refuses a branch that deletes or moves away existing tests", async () => {
    const task = await building();
    ws.branchChanges.set(task.branch!, [
      { status: "D", path: "tests/cart.test.ts" },
      { status: "R090", from: "tests/theme.test.ts", path: "src/theme-check.ts" },
    ]);
    await expect(app.tools.openPullRequest("ada", handoff)).rejects.toThrow(
      /removes tests that exist on main:\n- tests\/cart.test.ts\n- tests\/theme.test.ts → src\/theme-check.ts\nPut them back \(git restore --source=main/,
    );
  });

  it("raises the risk when the branch touches risky files, records the handoff, and adds the checklist to the PR", async () => {
    const task = await building();
    ws.branchChanges.set(task.branch!, [{ status: "M", path: "src/auth/session.ts" }]);
    await expect(app.tools.openPullRequest("ada", handoff)).resolves.toMatch(/Opened PR/);
    const after = app.store.task(task.id)!;
    expect(after).toMatchObject({
      status: "checks", // QA (hired in the demo) has it; security and review wait their turn
      spec: { risk: "high", riskReasons: ["auth"] },
      build: { tested: { commands: ["npm test"] } },
      checks: [
        { gate: "qa", status: "running" },
        { gate: "security", status: "pending" },
        { gate: "accessibility", status: "pending" }, // a dark mode toggle is UI work
        { gate: "review", status: "pending" },
      ],
    });
    expect(after.spec!.raisedBecause).toMatch(/Raised to high risk: src\/auth\/session.ts/);
    const pr = [...ws.pullRequests.values()][0]!;
    expect(pr.body).toContain("- [x] It does the thing — Header.tsx");
    expect(pr.body).toContain("## How it was tested\n- `npm test`");
  });
});

describe("the skills a lead picks for a task", () => {
  it("keeps them on the spec, and tells each agent to load the ones it has", async () => {
    await app.tools.createTask("lead", { ...base, title: "Add a dark mode toggle", skills: ["interface-craft", "bug-hunt", "interface-craft"] });
    const task = app.store.tasks()[0]!;
    expect(task.spec?.skills).toEqual(["interface-craft", "bug-hunt"]);
    await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    const brief = await app.tools.getMyTask("ada");
    // Ada builds the frontend: interface-craft is hers, bug-hunt is a checker's.
    expect(brief).toContain("Skills your lead picked for this task: load cubicle:interface-craft with the Skill tool before you change anything. Before open_pull_request, load cubicle:code-simplification");
    expect(brief).not.toContain("cubicle:bug-hunt");
    expect(await app.tools.reground("ada")).toContain("load cubicle:interface-craft with the Skill tool");
  });

  it("can change them with edit_task before anyone starts", async () => {
    await app.tools.createTask("lead", { ...base, title: "Add a dark mode toggle", skills: ["interface-craft"] });
    const task = app.store.tasks()[0]!;
    await app.tools.editTask("lead", { taskId: task.id, skills: ["plain-writing", "ui-stress-test"] });
    expect(app.store.task(task.id)!.spec?.skills).toEqual(["plain-writing", "ui-stress-test"]);
    await app.tools.editTask("lead", { taskId: task.id, title: "Add a theme toggle" });
    expect(app.store.task(task.id)!.spec?.skills).toEqual(["plain-writing", "ui-stress-test"]);
  });

  it("sends a task to a free builder who has the picks, unless the lead drops them", async () => {
    await app.tools.createTask("lead", { ...base, title: "Run the tests in CI", skills: ["ci-cd-and-automation"] });
    const task = app.store.tasks()[0]!;
    await expect(app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" })).rejects.toThrow(
      `Ada doesn't have ci-cd-and-automation, which you picked for ${task.id}; Linus has it and is free. Assign it to Linus, or take that skill out with edit_task if Ada should build it anyway.`,
    );
    expect(app.store.task(task.id)!.status).toBe("spec_ready");
    await app.tools.editTask("lead", { taskId: task.id, skills: ["installed-source"] });
    await expect(app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" })).resolves.toContain("Assigned");
  });

  it("lets any builder take it when the one with the picks is paused", async () => {
    await app.tools.createTask("lead", { ...base, title: "Run the tests in CI", skills: ["ci-cd-and-automation"] });
    const task = app.store.tasks()[0]!;
    app.store.updateAgent("linus", { paused: true });
    await expect(app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" })).resolves.toContain("Assigned");
  });

  it("lets any builder take it when the one with the picks is busy", async () => {
    await app.tools.createTask("lead", { ...base, title: "Add a booking endpoint" });
    await app.tools.createTask("lead", { ...base, title: "Run the tests in CI", skills: ["ci-cd-and-automation"] });
    const [first, ci] = app.store.tasks();
    await app.tools.assignTask("lead", { taskId: first!.id, workerName: "Linus" });
    await expect(app.tools.assignTask("lead", { taskId: ci!.id, workerName: "Ada" })).resolves.toContain("Assigned");
  });

  it("names none when a task has none", async () => {
    await app.tools.createTask("lead", { ...base, title: "Add a dark mode toggle" });
    const task = app.store.tasks()[0]!;
    expect(task.spec).not.toHaveProperty("skills");
    await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    expect(await app.tools.getMyTask("ada")).not.toContain("Skills your lead picked");
  });
});

describe("the skills a lead picks, with skills off", () => {
  it("names none, since agents have no skills to load", async () => {
    app.close();
    app = await demoApp({ agentSkills: false });
    await app.tools.createTask("lead", { ...base, title: "Add a dark mode toggle", skills: ["interface-craft"] });
    const task = app.store.tasks()[0]!;
    await app.tools.assignTask("lead", { taskId: task.id, workerName: "Ada" });
    expect(await app.tools.getMyTask("ada")).not.toContain("cubicle:");
  });
});
