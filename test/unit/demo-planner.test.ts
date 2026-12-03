import { describe, expect, it } from "vitest";
import { choicesFor, demoQuestions, isSmallTalk, planFor, POLISH_STORE_TASKS, subjectOf, taskToDrop } from "../../src/server/runtime/demo-planner.js";
import { humanRequests } from "../../src/server/runtime/scripted.js";
import { turnPrompt } from "../../src/server/core/prompts.js";
import { initialState } from "../../src/server/core/team.js";
import { branchForTask, isValidBranch } from "../../src/shared/names.js";

describe("the demo planner", () => {
  it.each([
    ["i want to make a website to have ecommerce", "an online store", "Build the product listing page"],
    ["Build me an online shop with a cart", "an online store", "Build the product listing page"],
    ["Start a blog for my travel posts", "a blog", "Add the blog post list"],
    ["Add login and sign up", "accounts and logins", "Add sign-up and log-in forms"],
    ["an admin dashboard with charts", "a dashboard", "Lay out the dashboard page"],
    ["a REST API with a database", "an API", "Add the data model and migrations"],
    ["a simple to-do app", "a to-do app", "Add the to-do list"],
    ["add dark mode please", "dark mode", "Add a dark mode toggle"],
    ["we need more tests", "tests", "Add tests for the core logic"],
    ["a portfolio website", "a website", "Build the hero section"],
  ])("plans %j as %s", (request, topic, firstTitle) => {
    const plan = planFor(request);
    expect(plan.topic).toBe(topic);
    expect(plan.tasks[0]!.title).toBe(firstTitle);
  });

  it("keeps the guided tour's plan for the suggested request", () => {
    expect(planFor("Polish the store before launch: dark mode, a shipping estimate at checkout, and tests for the cart total.").tasks).toBe(
      POLISH_STORE_TASKS,
    );
  });

  it("builds a sensible plan from the request's own words when no template fits", () => {
    const plan = planFor("can you build me a recipe finder");
    expect(plan.topic).toBe("the recipe finder");
    expect(plan.tasks.map((t) => t.title)).toEqual([
      "Set up the recipe finder data",
      "Build the main recipe finder screen",
      "Polish the recipe finder",
    ]);
    expect(plan.tasks[1]!.files).toContain("src/recipe-finder/RecipeFinder.tsx");
  });

  it("always gives three tasks, one question, valid branches and a test file last", () => {
    for (const request of ["ecommerce", "blog", "login", "dashboard", "api", "todo", "dark mode", "tests", "website", "a weather widget", "!!!"]) {
      const plan = planFor(request);
      expect(plan.tasks).toHaveLength(3);
      expect(plan.tasks.filter((t) => t.question)).toHaveLength(1);
      for (const t of plan.tasks) {
        expect(isValidBranch(branchForTask(t.title))).toBe(true);
        expect(t.files.at(-1)).toMatch(/test|\.yml$|package\.json$/);
      }
    }
  });

  it("finds the subject and spots small talk", () => {
    expect(subjectOf("I want to make a habit tracker for my team")).toBe("habit tracker team");
    expect(subjectOf("!!!")).toBe("project");
    expect(isSmallTalk("thanks!")).toBe(true);
    expect(isSmallTalk("ok")).toBe(true);
    expect(isSmallTalk("ok, now add a blog")).toBe(false);
  });

  it("reads the human's requests out of a turn prompt", () => {
    const lead = initialState("acme", 2, true).agents[0]!;
    const prompt = turnPrompt(lead, [
      { from: "human", text: "Build an online store" },
      { from: "Ada", text: "Opened PR #1" },
      { from: "human", text: "Also a blog\nwith tags" },
    ]);
    expect(humanRequests(prompt)).toEqual(["Build an online store", "Also a blog\nwith tags"]);
  });
});

describe("the demo's questions", () => {
  it("each comes with two to four choices, the agent's pick first", () => {
    const questions = demoQuestions();
    expect(questions.length).toBeGreaterThan(5);
    for (const q of questions) {
      const choices = choicesFor(q);
      expect(choices, q).toBeDefined();
      expect(choices!.length).toBeGreaterThanOrEqual(2);
      expect(choices!.length).toBeLessThanOrEqual(4);
      expect(choices![0]!.recommended, q).toBe(true);
      expect(choices!.filter((c) => c.recommended)).toHaveLength(1);
    }
  });
});

describe("the demo lead dropping a task from its plan", () => {
  const plan = POLISH_STORE_TASKS.map((t) => ({ title: t.title }));

  it("finds the task the visitor named, when they asked to drop it", () => {
    expect(taskToDrop("Drop the dark mode toggle", plan)?.title).toBe("Add a dark mode toggle");
    expect(taskToDrop("skip the shipping estimate please", plan)?.title).toBe("Show a shipping estimate at checkout");
    expect(taskToDrop("We don't need cart tests", plan)?.title).toBe("Add tests for the cart total");
  });

  it("drops nothing when they didn't ask to, or it's unclear which task", () => {
    expect(taskToDrop("Do the cart tests first", plan)).toBeNull();
    expect(taskToDrop("Remove one of them", plan)).toBeNull();
    expect(taskToDrop("drop it", plan)).toBeNull();
    expect(taskToDrop("drop the dark mode", [{ title: "Add a dark mode toggle" }, { title: "Test dark mode colours" }])).toBeNull();
  });
});
