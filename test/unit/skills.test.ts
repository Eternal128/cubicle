import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import { configSchema } from "../../src/shared/schemas.js";
import { pickTaskFor, SKILL_KEYS, SKILLS, skillFor, skillTitle } from "../../src/shared/skills.js";

const t = (title: string, description = "") => ({ title, description });

describe("worker specialties", () => {
  it("gives the default team different specialties", () => {
    const workers = initialState("acme", 3, false).agents.filter((a) => a.role === "worker");
    expect(workers.map((w) => [w.name, w.skill])).toEqual([
      ["Ada", "frontend"],
      ["Linus", "backend"],
      ["Grace", "testing"],
    ]);
    expect(initialState("acme", 2, false).agents[0]!.skill).toBeNull();
  });

  it("reads a task's specialty from its words, tests first", () => {
    expect(skillFor("Add a dark mode toggle")).toBe("frontend");
    expect(skillFor("Show a shipping estimate at checkout")).toBe("backend");
    expect(skillFor("Add tests for the checkout API")).toBe("testing");
    expect(skillFor("Write a CONTRIBUTING guide")).toBe("docs");
    expect(skillFor("Set up a deploy workflow")).toBe("devops");
    expect(skillFor("Tidy things up")).toBeNull();
  });

  it("hands a worker the task that fits them, else a general one, else anything", () => {
    const tasks = [t("Add tests for the cart total"), t("Tidy things up"), t("Add a dark mode toggle")];
    expect(pickTaskFor("frontend", tasks)?.title).toBe("Add a dark mode toggle");
    expect(pickTaskFor("backend", tasks)?.title).toBe("Tidy things up");
    expect(pickTaskFor("backend", [tasks[0]!])?.title).toBe("Add tests for the cart total");
    expect(pickTaskFor("docs", [])).toBeUndefined();
  });

  it("titles every specialty, and calls a worker without one a Generalist", () => {
    for (const key of SKILL_KEYS) expect(skillTitle(key)).toBe(SKILLS[key].title);
    expect(skillTitle(null)).toBe("Generalist");
    expect(skillTitle(undefined)).toBe("Generalist");
  });

  it("shows these exact titles for the five specialties", () => {
    expect(SKILL_KEYS.map((key) => skillTitle(key))).toEqual(["Frontend", "Backend", "Testing", "DevOps", "Docs"]);
  });

  it("lets the config name each worker, pick their specialty and model", () => {
    const config = configSchema.parse({ team: [{ name: "Mia", skill: "docs", model: "opus" }, {}] });
    const workers = initialState("acme", config.workers, false, config.team).agents.slice(1);
    expect(workers).toMatchObject([
      { id: "mia", name: "Mia", skill: "docs", model: "opus" },
      { id: "linus", name: "Linus", skill: "backend", model: null },
    ]);
  });

  it("refuses duplicate or reserved names in the team", () => {
    const problem = (config: unknown) => configSchema.safeParse(config).error?.issues.map((i) => i.message).join(" ");
    expect(problem({ team: [{ name: "Ada" }, { name: "ada" }] })).toMatch(/Two workers are called "ada"/);
    expect(problem({ team: [{ name: "Lead" }] })).toMatch(/taken by the lead/);
    expect(problem({ team: [{ name: "Robert'); DROP" }] })).toMatch(/one word/);
  });
});
