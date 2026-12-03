// getPrChecks (the get_pr_checks tool): the spec's edge cases, at the ToolHost level.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let taskId: string;
const PR = "https://github.com/o/r/pull/7";

beforeEach(async () => {
  app = await demoApp();
  await app.tools.createTask("lead", { title: "Fix footer", description: "Links.", goal: "Ship it", acceptance: ["It works"], risk: "low" });
  taskId = app.store.tasks().find((t) => t.title === "Fix footer")!.id;
  await app.tools.assignTask("lead", { taskId, workerName: "ada" });
});

afterEach(async () => {
  await app.close();
});

const ws = () => app.workspace as MemoryWorkspace;
const withPr = (prUrl: string) => app.store.updateTask(taskId, { prUrl });

describe("getPrChecks", () => {
  it("says so plainly when the task has no PR yet", async () => {
    expect(await app.tools.getPrChecks("ada")).toMatch(/no pull request yet/);
  });

  it("says so plainly when the worker has no task", async () => {
    app.store.updateAgent("ada", { taskId: null });
    expect(await app.tools.getPrChecks("ada")).toMatch(/don't have a task/);
  });

  it("reads only the caller's own task's PR", async () => {
    withPr(PR);
    ws().setChecks(PR, [{ name: "own", state: "passing", description: null }]);
    ws().setChecks("https://github.com/o/r/pull/99", [{ name: "other", state: "failing", description: "secret" }]);
    expect(await app.tools.getPrChecks("ada")).toBe("own: passing");
  });

  it("is for workers only", async () => {
    withPr(PR);
    await expect(app.tools.getPrChecks("lead")).rejects.toThrow();
  });

  it("says there are no checks yet, with the PR number", async () => {
    withPr(PR);
    expect(await app.tools.getPrChecks("ada")).toBe("No checks on PR #7 yet.");
  });

  it("prints the scripted Vercel failure with its description", async () => {
    withPr(PR);
    ws().setChecks(PR, [{ name: "Vercel", state: "failing", description: "Deployment rate limited — retry in 24 hours" }]);
    expect(await app.tools.getPrChecks("ada")).toBe("Vercel: failing — Deployment rate limited — retry in 24 hours");
  });

  it("shows state only when there is no description, and keeps pending", async () => {
    withPr(PR);
    ws().setChecks(PR, [
      { name: "lint", state: "pending", description: null },
      { name: "Vercel", state: "pending", description: "Building" },
    ]);
    expect(await app.tools.getPrChecks("ada")).toBe("lint: pending\nVercel: pending — Building");
  });

  it("lists every check", async () => {
    withPr(PR);
    ws().setChecks(PR, Array.from({ length: 25 }, (_, i) => ({ name: `c${i}`, state: "passing" as const, description: null })));
    expect((await app.tools.getPrChecks("ada")).split("\n")).toHaveLength(25);
  });

  it("says there are no GitHub checks for a local review branch, without asking GitHub", async () => {
    withPr("local:feat/fix-footer");
    let called = false;
    ws().pullRequestChecks = async () => {
      called = true;
      return [];
    };
    expect(await app.tools.getPrChecks("ada")).toMatch(/no GitHub checks/);
    expect(called).toBe(false);
  });

  it("gives a plain sentence when GitHub is paused, without asking GitHub", async () => {
    withPr(PR);
    let called = false;
    ws().githubPausedUntil = () => Date.now() + 60_000;
    ws().pullRequestChecks = async () => {
      called = true;
      return [];
    };
    expect(await app.tools.getPrChecks("ada")).toMatch(/slow down/);
    expect(called).toBe(false);
  });

  it("gives a plain sentence when gh fails, leaking nothing from the error", async () => {
    withPr(PR);
    ws().pullRequestChecks = async () => {
      throw new Error("gh: HTTP 502 at /usr/bin/gh secret-token");
    };
    const out = await app.tools.getPrChecks("ada");
    expect(out).toMatch(/PR #7/);
    expect(out).not.toMatch(/secret-token|HTTP 502|\bat \//);
  });
});
