import { describe, expect, it } from "vitest";
import { configFor, currentSettings, planTeamChange } from "../../src/server/core/settings.js";
import { initialState } from "../../src/server/core/team.js";
import { configSchema } from "../../src/shared/schemas.js";
import type { Task } from "../../src/shared/types.js";

const team = () => initialState("acme", 2, false).agents;
const task = (over: Partial<Task>): Task => ({ id: "t1", title: "Add search", description: "", status: "in_progress", assigneeId: "linus", branch: "feat/x", prUrl: null, note: null, createdAt: 1, updatedAt: 1, ...over });

describe("changing the team", () => {
  it("keeps existing workers (sessions, spend), adds new ones and updates specialties", () => {
    const agents = team();
    agents[1] = { ...agents[1]!, sessionId: "s-ada", costUsd: 1.5 };
    const change = planTeamChange(agents, [], [
      { name: "Ada", skill: "testing" },
      { name: "Linus", skill: "backend", model: "opus" },
      { name: "Grace", skill: "docs" },
    ]);
    expect(change.workers.map((w) => [w.name, w.skill, w.model])).toEqual([
      ["Ada", "testing", null],
      ["Linus", "backend", "opus"],
      ["Grace", "docs", null],
    ]);
    expect(change.workers[0]).toMatchObject({ sessionId: "s-ada", costUsd: 1.5 });
    expect(change.added.map((w) => w.id)).toEqual(["grace"]);
    expect(change.removed).toEqual([]);
  });

  it("removes a free worker, but not one in the middle of a task", () => {
    const agents = team();
    expect(planTeamChange(agents, [], [{ name: "Ada", skill: "frontend" }]).removed.map((w) => w.id)).toEqual(["linus"]);
    agents[2] = { ...agents[2]!, taskId: "t1" };
    expect(() => planTeamChange(agents, [task({})], [{ name: "Ada", skill: "frontend" }])).toThrow(/Linus is working on "Add search"/);
    // A task already in review doesn't keep them.
    expect(planTeamChange(agents, [task({ status: "review" })], [{ name: "Ada", skill: "frontend" }]).removed).toHaveLength(1);
  });

  it("treats a rename as leaving and joining", () => {
    const change = planTeamChange(team(), [], [{ name: "Ada", skill: "frontend" }, { name: "Mia", skill: "backend" }]);
    expect(change.added.map((w) => w.name)).toEqual(["Mia"]);
    expect(change.removed.map((w) => w.name)).toEqual(["Linus"]);
  });
});

describe("settings and the config file", () => {
  const base = configSchema.parse({ baseBranch: "develop" });

  it("reads the form's values from the team and config", () => {
    expect(currentSettings(team(), { ...base, model: "sonnet", officeName: "HQ" })).toEqual({
      team: [
        { name: "Ada", skill: "frontend" },
        { name: "Linus", skill: "backend" },
      ],
      model: "sonnet",
      turnBudgetUsd: 1,
      agentBudgetUsd: 5,
      workerAllowedTools: [],
      officeName: "HQ",
      mcpServers: {},
      env: {},
      keepAgentsRunning: true,
    });
  });

  it("writes a valid config, keeping what Settings doesn't edit", () => {
    const config = configFor({ team: [{ name: "Ada", skill: "frontend", model: " " }], turnBudgetUsd: 2, agentBudgetUsd: 10, workerAllowedTools: ["Bash(make test:*)"], officeName: " HQ " }, base);
    expect(config).toMatchObject({ baseBranch: "develop", workers: 1, team: [{ name: "Ada", skill: "frontend" }], turnBudgetUsd: 2, officeName: "HQ" });
    expect(config.team![0]).not.toHaveProperty("model");
    const passing = configFor({ team: [{ name: "Ada", skill: "frontend" }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] }, { ...base, passEnv: ["NPM_TOKEN"] });
    expect(passing.passEnv).toEqual(["NPM_TOKEN"]);
  });

  it("refuses two workers with the same name", () => {
    expect(() => configFor({ team: [{ name: "Ada", skill: "frontend" }, { name: "ADA", skill: "docs" }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] }, base)).toThrow(
      /Two workers are called "ada"/,
    );
  });
});
