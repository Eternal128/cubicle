import { describe, expect, it } from "vitest";
import { configFor, currentSettings, planCheckerChange, planTeamChange } from "../../src/server/core/settings.js";
import { initialState, makeChecker } from "../../src/server/core/team.js";
import { configSchema, settingsBody, DEFAULT_ALLOWED_DOMAINS, SECRET_MASK } from "../../src/shared/schemas.js";
import type { Task } from "../../src/shared/types.js";
import { mergeSites, removedEnvNames } from "../../src/web/panels/SettingsModal.js";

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
      approvePlans: true,
      costProfile: "economy",
      sandbox: { enabled: true, allowedDomains: DEFAULT_ALLOWED_DOMAINS },
      qa: { enabled: false, name: "Margaret" },
      security: { enabled: false, name: "Radia" },
      accessibility: { enabled: false, name: "Vint" },
      performance: { enabled: false, name: "Donald" },
      reviewer: { enabled: false, name: "Edsger" },
    });
  });

  it("writes a valid config, keeping what Settings doesn't edit", () => {
    const config = configFor({ team: [{ name: "Ada", skill: "frontend", model: " " }], turnBudgetUsd: 2, agentBudgetUsd: 10, workerAllowedTools: ["Bash(make test:*)"], officeName: " HQ " }, base);
    expect(config).toMatchObject({ baseBranch: "develop", workers: 1, team: [{ name: "Ada", skill: "frontend" }], turnBudgetUsd: 2, officeName: "HQ" });
    expect(config.team![0]).not.toHaveProperty("model");
    const passing = configFor({ team: [{ name: "Ada", skill: "frontend" }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] }, { ...base, passEnv: ["NPM_TOKEN"] });
    expect(passing.passEnv).toEqual(["NPM_TOKEN"]);
    // Skills turned off in the file stay off; Settings doesn't show the switch.
    const form = { team: [{ name: "Ada", skill: "frontend" as const }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] };
    expect(configFor(form, { ...base, agentSkills: false }).agentSkills).toBe(false);
    expect(configFor(form, base).agentSkills).toBe(true);
    expect(configFor(form, { ...base, nudgeAfterMinutes: 25 }).nudgeAfterMinutes).toBe(25);
    // The runtime is set in the file only: saving Settings keeps it.
    const codex = configFor({ team: [{ name: "Ada", skill: "frontend" }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] }, { ...base, runtime: "codex" });
    expect(codex.runtime).toBe("codex");
    expect(passing.runtime).toBe("claude");
  });

  it("keeps every field the window doesn't show", () => {
    const hidden = { baseBranch: "develop", passEnv: ["NPM_TOKEN"], agentSkills: false, nudgeAfterMinutes: 25, rateLimitMaxWaitHours: 24, runtime: "codex" as const };
    // A field added to the config and not to the window lands here: give it a value above that isn't its default.
    const shown = ["workers", ...Object.keys(settingsBody.shape)];
    expect(Object.keys(configSchema.shape).filter((key) => !shown.includes(key)).sort()).toEqual(Object.keys(hidden).sort());
    const form = { team: [{ name: "Ada", skill: "frontend" as const }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] };
    expect(configFor(form, { ...base, ...hidden })).toMatchObject(hidden);
  });

  it("keeps the lead's own model, or none (the team's)", () => {
    const form = { team: [{ name: "Ada", skill: "frontend" as const }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] };
    expect(configFor({ ...form, model: "sonnet", leadModel: " haiku " }, base)).toMatchObject({ model: "sonnet", leadModel: "haiku" });
    expect(configFor({ ...form, leadModel: "" }, base)).not.toHaveProperty("leadModel");
    expect(currentSettings(team(), { ...base, leadModel: "haiku" }).leadModel).toBe("haiku");
    expect(currentSettings(team(), base)).not.toHaveProperty("leadModel");
  });

  it("asks before starting plans unless turned off, and keeps the choice", () => {
    expect(base.approvePlans).toBe(true);
    const form = { team: [{ name: "Ada", skill: "frontend" as const }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] };
    expect(configFor({ ...form, approvePlans: false }, base).approvePlans).toBe(false);
    expect(currentSettings(team(), { ...base, approvePlans: false }).approvePlans).toBe(false);
  });

  it("refuses two workers with the same name", () => {
    expect(() => configFor({ team: [{ name: "Ada", skill: "frontend" }, { name: "ADA", skill: "docs" }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] }, base)).toThrow(
      /Two workers are called "ada"/,
    );
  });
});

describe("saving environment variables", () => {
  const saved = configSchema.parse({ env: { A_KEY: "real-a", B_KEY: "real-b" } });
  const form = { team: [{ name: "Ada", skill: "frontend" as const }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] };
  const envAfter = (extra: { env?: Record<string, string>; clearEnv?: string[] }) => configFor({ ...form, ...extra }, saved).env;

  it("keeps every saved variable when env is not sent", () => {
    expect(envAfter({})).toEqual({ A_KEY: "real-a", B_KEY: "real-b" });
  });

  it("keeps the saved value behind a masked one, and never stores the bullets", () => {
    expect(envAfter({ env: { A_KEY: SECRET_MASK, B_KEY: SECRET_MASK } })).toEqual({ A_KEY: "real-a", B_KEY: "real-b" });
  });

  it("keeps a saved variable that is left out of a sent env", () => {
    expect(envAfter({ env: { A_KEY: SECRET_MASK } })).toEqual({ A_KEY: "real-a", B_KEY: "real-b" });
    expect(envAfter({ env: {} })).toEqual({ A_KEY: "real-a", B_KEY: "real-b" });
  });

  it("removes exactly the names in clearEnv", () => {
    expect(envAfter({ clearEnv: ["A_KEY"] })).toEqual({ B_KEY: "real-b" });
    expect(envAfter({ env: { B_KEY: SECRET_MASK }, clearEnv: ["A_KEY", "B_KEY"] })).toEqual({});
  });

  it("adds or replaces a variable sent with a real value", () => {
    expect(envAfter({ env: { A_KEY: "new-a", C_KEY: "new-c", B_KEY: SECRET_MASK } })).toEqual({ A_KEY: "new-a", B_KEY: "real-b", C_KEY: "new-c" });
  });

  it("drops a masked value for a name that isn't saved", () => {
    expect(envAfter({ env: { GHOST: SECRET_MASK } })).toEqual({ A_KEY: "real-a", B_KEY: "real-b" });
  });

  it("ignores a clearEnv name that doesn't exist", () => {
    expect(envAfter({ clearEnv: ["NOPE"] })).toEqual({ A_KEY: "real-a", B_KEY: "real-b" });
  });

  it("keeps an empty string as a real value, not a clear", () => {
    expect(envAfter({ env: { A_KEY: "" } })).toEqual({ A_KEY: "", B_KEY: "real-b" });
  });

  it("refuses a name that has a value and is also cleared, naming it but not its value", () => {
    const attempt = () => configFor({ ...form, env: { A_KEY: "secret-new" }, clearEnv: ["A_KEY"] }, saved);
    expect(attempt).toThrow(/A_KEY/);
    expect(attempt).not.toThrow(/secret-new|real-a/);
  });

  it("never shows real values or clearEnv when read back", () => {
    const shown = currentSettings(team(), saved);
    expect(shown.env).toEqual({ A_KEY: SECRET_MASK, B_KEY: SECRET_MASK });
    expect(shown).not.toHaveProperty("clearEnv");
  });
});

describe("which variables a save clears", () => {
  it("is the names loaded that are gone from the box", () => {
    expect(removedEnvNames({ A: "••••••••", B: "••••••••" }, { A: "••••••••", C: "x" })).toEqual(["B"]);
    expect(removedEnvNames({ A: "••••••••" }, {})).toEqual(["A"]);
    expect(removedEnvNames(undefined, { A: "x" })).toEqual([]);
  });
});

describe("hiring and letting go of QA", () => {
  const margaret = () => ({ ...makeChecker("qa", { name: "Margaret" }), taskId: "t1" });

  it("hires QA, keeps the same QA when only the model changes, and lets QA go", () => {
    expect(planCheckerChange("qa", undefined, [], { enabled: true, name: "Margaret" })).toMatchObject({ added: true, agent: { name: "Margaret", role: "qa" } });
    const kept = planCheckerChange("qa", margaret(), [], { enabled: true, name: "Margaret", model: "opus" });
    expect(kept).toMatchObject({ added: false, removed: null, agent: { id: "margaret", model: "opus" } });
    expect(planCheckerChange("qa", margaret(), [], { enabled: false, name: "Margaret" })).toMatchObject({ agent: null, removed: { id: "margaret" } });
  });

  it("refuses to let QA go or rename them in the middle of a check", () => {
    const testing = [task({ status: "checks", assigneeId: "linus" })];
    expect(() => planCheckerChange("qa", margaret(), testing, { enabled: false, name: "Margaret" })).toThrow('Margaret is testing "Add search"');
    expect(() => planCheckerChange("qa", margaret(), testing, { enabled: true, name: "Hedy" })).toThrow("Let them finish");
    // Once the check is over, it's fine.
    expect(planCheckerChange("qa", margaret(), [task({ status: "review" })], { enabled: false, name: "Margaret" }).removed?.id).toBe("margaret");
  });
});

describe("saving the sandbox's websites", () => {
  const loaded = ["registry.npmjs.org", "pypi.org"];

  it("keeps a site allowed elsewhere after Settings opened", () => {
    // The human clicked Allow in Needs you (or their Claude did) while the window was open.
    expect(mergeSites(loaded, loaded, [...loaded, "api.stripe.com"])).toEqual(["registry.npmjs.org", "pypi.org", "api.stripe.com"]);
  });

  it("still applies the edits made in the window", () => {
    const latest = [...loaded, "api.stripe.com"];
    expect(mergeSites(loaded, ["registry.npmjs.org", "*.example.com"], latest)).toEqual(["registry.npmjs.org", "*.example.com", "api.stripe.com"]);
    // Removing a site here removes it, even though it's still in the latest list.
    expect(mergeSites(loaded, ["pypi.org"], latest)).toEqual(["pypi.org", "api.stripe.com"]);
  });

  it("is just the form's list when nothing changed elsewhere", () => {
    expect(mergeSites(loaded, ["pypi.org", "crates.io"], loaded)).toEqual(["pypi.org", "crates.io"]);
    expect(mergeSites(loaded, [], loaded)).toEqual([]);
  });
});
