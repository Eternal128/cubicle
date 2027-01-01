// Drives Cubicle's tools through the real MCP protocol, the way Claude Code does.
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp, mcpClient, text, type ToolCall } from "../helpers.js";

let app: App;
let lead: Client;
let ada: Client;

beforeEach(async () => {
  app = await demoApp();
  lead = await mcpClient(app, "lead");
  ada = await mcpClient(app, "ada");
});

afterEach(async () => {
  await lead.close();
  await ada.close();
  await app.close();
});

const call = (client: Client, name: string, args: Record<string, unknown> = {}) =>
  client.callTool({ name, arguments: args }) as Promise<ToolCall>;

describe("MCP tools", () => {
  it("gives each role only its own tools", async () => {
    const leadTools = (await lead.listTools()).tools.map((t) => t.name).sort();
    const workerTools = (await ada.listTools()).tools.map((t) => t.name).sort();
    expect(leadTools).toEqual(["ask_human", "assign_task", "create_task", "drop_task", "edit_task", "list_tasks", "send_message"]);
    expect(workerTools).toEqual(["ask_human", "get_my_task", "get_pr_checks", "list_tasks", "open_pull_request", "reply_to_review", "request_website", "send_message", "update_from_main", "update_task"]);
  });

  it("shows a worker the CI checks on their own task's PR", async () => {
    expect(text(await call(ada, "get_pr_checks"))).toMatch(/don't have a task/);

    const taskId = /task_\w+/.exec(text(await call(lead, "create_task", { title: "Fix footer", description: "Links.", goal: "Ship it", acceptance: ["It works"], risk: "low" })))![0];
    await call(lead, "assign_task", { taskId, workerName: "ada" });
    expect(text(await call(ada, "get_pr_checks"))).toMatch(/no pull request yet/);

    const ws = app.workspace as MemoryWorkspace;
    ws.commit("feat/fix-footer", "Fix footer");
    await call(ada, "open_pull_request", { title: "Fix footer", body: "Fixed.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "app.test.ts passes" }] });
    const url = app.store.task(taskId)!.prUrl!;
    // The PR is open, so Ada is free again: send the task back to her and read its checks.
    app.store.updateAgent("ada", { taskId });
    // Until GitHub's list is set, the demo's checks follow the PR's health: passing.
    expect(text(await call(ada, "get_pr_checks"))).toBe("Checks on PR #1, as GitHub reports them:\n- CI: passing");

    ws.setChecks(url, [
      { name: "Vercel", state: "failing", description: "Deployment rate limited — retry in 24 hours", url: null, outside: null },
      { name: "test (22)", state: "passing", description: null, url: null, outside: null },
    ]);
    expect(text(await call(ada, "get_pr_checks"))).toBe(
      "Checks on PR #1, as GitHub reports them:\n- Vercel: failing — Deployment rate limited — retry in 24 hours\n- test (22): passing",
    );
  });

  it("merges main into a worker's branch when they ask, and leaves conflicts for them", async () => {
    expect(text(await call(ada, "update_from_main"))).toMatch(/don't have a task/);

    const taskId = /task_\w+/.exec(text(await call(lead, "create_task", { title: "Fix reminders", description: "Timers.", goal: "Ship it", acceptance: ["It works"], risk: "low" })))![0];
    await call(lead, "assign_task", { taskId, workerName: "ada" });
    const ws = app.workspace as MemoryWorkspace;
    const before = (await ws.branchCommits("feat/fix-reminders")).length;
    expect(text(await call(ada, "update_from_main"))).toBe("Your branch now has everything on main. Run the tests again: results from before the merge no longer count.");
    expect(await ws.branchCommits("feat/fix-reminders")).toHaveLength(before + 1);

    ws.conflictsOnMerge.set("Ada", ["test/due.test.js"]);
    const conflicted = text(await call(ada, "update_from_main"));
    expect(conflicted).toMatch(/^Merging main into your branch left conflicts in:\n- test\/due.test.js\nResolve the conflict markers/);

    // While the branch is being checked, it isn't the builder's to change.
    app.store.updateTask(taskId, { status: "checks" });
    const refused = await call(ada, "update_from_main");
    expect(refused.isError).toBe(true);
    expect(text(refused)).toBe(`${taskId} is checks, so its branch is being checked. Wait until it comes back to you.`);
  });

  it("runs a task from creation to pull request", async () => {
    const created = text(await call(lead, "create_task", { title: "Add a dark mode toggle", description: "Header switch. Done when tests pass.", goal: "Ship it", acceptance: ["It works"], risk: "low" }));
    const taskId = /task_\w+/.exec(created)![0];

    expect(text(await call(lead, "assign_task", { taskId, workerName: "ada" }))).toContain("feat/add-a-dark-mode-toggle");
    expect(text(await call(ada, "get_my_task"))).toContain("Header switch.");
    await call(ada, "update_task", { status: "in_progress", note: "Starting" });

    const noCommits = await call(ada, "open_pull_request", { title: "Add toggle", body: "What and how tested.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "app.test.ts passes" }] });
    expect(noCommits.isError).toBe(true);
    expect(text(noCommits)).toMatch(/no commits/);

    (app.workspace as MemoryWorkspace).commit("feat/add-a-dark-mode-toggle", "Add dark mode toggle");
    const opened = await call(ada, "open_pull_request", { title: "Add toggle", body: "What and how tested.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "app.test.ts passes" }] });
    expect(opened.isError).toBeFalsy();
    expect(text(opened)).toContain("/pull/1");

    const task = app.store.task(taskId)!;
    // The demo team has every checker, so a built task goes to checks: QA first, then accessibility (it's UI), then review.
    expect(task.status).toBe("checks");
    expect(task.checks).toEqual([
      { gate: "qa", status: "running", note: "Margaret is testing it" },
      { gate: "accessibility", status: "pending" },
      { gate: "review", status: "pending" },
    ]);
    expect(app.store.agent("margaret")).toMatchObject({ taskId: task.id, branch: task.branch });
    expect(task.prUrl).toMatch(/\/pull\/1$/);
    expect(app.store.agent("ada")!.taskId).toBeNull();
  });

  it("lets an auditor, then the reviewer, read the task and submit a review, checked, through MCP", async () => {
    const edsger = await mcpClient(app, "edsger");
    const vint = await mcpClient(app, "vint");
    try {
      expect((await vint.listTools()).tools.map((t) => t.name).sort()).toEqual(["ask_human", "get_my_task", "list_tasks", "send_message", "submit_review"]);
      expect((await edsger.listTools()).tools.map((t) => t.name).sort()).toEqual(["ask_human", "get_my_task", "list_tasks", "send_message", "submit_review"]);
      const created = text(await call(lead, "create_task", { title: "Add a dark mode toggle", description: "Header switch.", goal: "Ship it", acceptance: ["It works"], risk: "low" }));
      const taskId = /task_\w+/.exec(created)![0];
      await call(lead, "assign_task", { taskId, workerName: "ada" });
      (app.workspace as MemoryWorkspace).commit("feat/add-a-dark-mode-toggle", "Add dark mode toggle", ["src/theme.ts"]);
      await call(ada, "open_pull_request", { title: "Add toggle", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "app.test.ts" }] });
      await app.tools.reportTests("margaret", { result: "pass", notes: "Fine." });
      await app.tools.whenTestsDone();

      // A UI change: the accessibility auditor reads it before the reviewer does.
      expect(text(await call(edsger, "get_my_task"))).toMatch(/don't have a task/);
      expect(text(await call(vint, "get_my_task"))).toMatch(/^Audit \(accessibility\) task_\w+: "Add a dark mode toggle"/);
      expect(text(await call(vint, "submit_review", { taskId, verdict: "approve", summary: "Labelled and keyboard-ready.", doneWell: ["Has a name."] }))).toBe(
        "Recorded. Approved. The task moves on.",
      );
      expect(text(await call(edsger, "get_my_task"))).toMatch(/Review task_\w+: "Add a dark mode toggle"[\s\S]*diff --git a\/src\/theme.ts/);
      const noPraise = await call(edsger, "submit_review", { taskId, verdict: "approve", summary: "Fine.", doneWell: [] });
      expect(noPraise.isError).toBe(true);
      expect(text(noPraise)).toMatch(/at least one thing done well/);
      const overBlocker = await call(edsger, "submit_review", {
        taskId,
        verdict: "approve",
        summary: "Fine.",
        findings: [{ severity: "critical", axis: "security", file: "src/theme.ts", issue: "Leaks the token.", fix: "Drop it." }],
        doneWell: ["Small."],
      });
      expect(overBlocker.isError).toBe(true);
      expect(text(overBlocker)).toMatch(/can't approve with a critical finding open/);
      expect(text(await call(edsger, "submit_review", { taskId, verdict: "approve", summary: "Fine.", doneWell: ["Small."] }))).toBe("Recorded. Approved. The task moves on.");
      expect(app.store.task(taskId)!.status).toBe("review");
    } finally {
      await edsger.close();
      await vint.close();
    }
  });

  it("refuses commits and PR bodies with AI attribution", async () => {
    const taskId = /task_\w+/.exec(text(await call(lead, "create_task", { title: "Fix footer", description: "Links.", goal: "Ship it", acceptance: ["It works"], risk: "low" })))![0];
    await call(lead, "assign_task", { taskId, workerName: "Ada" });
    const ws = app.workspace as MemoryWorkspace;
    ws.commit("feat/fix-footer", "Fix footer\n\nCo-Authored-By: Claude <noreply@anthropic.com>");

    const refused = await call(ada, "open_pull_request", { title: "Fix footer", body: "Fixed.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "app.test.ts passes" }] });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toMatch(/AI attribution/);

    ws.commits.set("feat/fix-footer", ["Fix footer"]);
    const body = await call(ada, "open_pull_request", { title: "Fix footer", body: "Fixed.\n\n🤖 Generated with [Claude Code](https://claude.com)", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "app.test.ts passes" }] });
    expect(text(body)).toMatch(/Remove the AI attribution/);
  });

  it("validates input before Cubicle sees it", async () => {
    const result = await call(lead, "create_task", { title: "", description: "x", goal: "Ship it", acceptance: ["It works"], risk: "low" });
    expect(result.isError).toBe(true);
    expect(app.store.tasks()).toHaveLength(0);
  });

  it("explains refusals so the model can recover", async () => {
    const t1 = /task_\w+/.exec(text(await call(lead, "create_task", { title: "One", description: "1", goal: "Ship it", acceptance: ["It works"], risk: "low" })))![0];
    const t2 = /task_\w+/.exec(text(await call(lead, "create_task", { title: "Two", description: "2", goal: "Ship it", acceptance: ["It works"], risk: "low" })))![0];
    await call(lead, "assign_task", { taskId: t1, workerName: "Ada" });
    expect(text(await call(lead, "assign_task", { taskId: t2, workerName: "Ada" }))).toMatch(/Ada is busy with task_/);
    expect(text(await call(lead, "assign_task", { taskId: t2, workerName: "Zed" }))).toMatch(/No worker called "Zed".*Ada, Linus/);
    expect(text(await call(lead, "create_task", { title: "one", description: "dup", goal: "Ship it", acceptance: ["It works"], risk: "low" }))).toMatch(/already an open task/);
    expect(text(await call(ada, "send_message", { to: "Nobody", text: "hi" }))).toMatch(/No one called/);
  });

  it("lets the lead drop a task nobody has started, and only that", async () => {
    const make = async (title: string, more: Record<string, unknown> = {}) =>
      /task_\w+/.exec(text(await call(lead, "create_task", { title, description: "x", goal: "Ship it", acceptance: ["It works"], risk: "low", ...more })))![0];
    const toggle = await make("Add a dark mode toggle");
    const cart = await make("Add cart tests");
    const after = await make("Polish the cart page", { dependsOn: [cart] });

    // Something waits for it: say what, and how to fix that first.
    const waited = await call(lead, "drop_task", { taskId: cart });
    expect(waited.isError).toBe(true);
    expect(text(waited)).toContain(`${after} "Polish the cart page" waits for ${cart}. Change what it waits for with edit_task, or drop it first.`);

    // Started work isn't dropped from under its builder.
    await call(lead, "assign_task", { taskId: toggle, workerName: "Ada" });
    const started = await call(lead, "drop_task", { taskId: toggle });
    expect(started.isError).toBe(true);
    expect(text(started)).toMatch(/is assigned; only tasks nobody has started can be dropped/);

    expect(text(await call(lead, "drop_task", { taskId: after }))).toBe(`Dropped ${after} "Polish the cart page".`);
    expect(text(await call(lead, "drop_task", { taskId: cart }))).toBe(`Dropped ${cart} "Add cart tests".`);
    expect(app.store.tasks().map((t) => t.title)).toEqual(["Add a dark mode toggle"]);
    expect((await ada.listTools()).tools.map((t) => t.name)).not.toContain("drop_task");
  });

  it("holds a planned task until the human starts the plan", async () => {
    const approving = await demoApp({ approvePlans: true });
    const boss = await mcpClient(approving, "lead");
    try {
      const created = text(await call(boss, "create_task", { title: "Add a dark mode toggle", description: "Header switch.", goal: "Ship it", acceptance: ["It works"], risk: "low" }));
      expect(created).toMatch(/The human approves the plan before work starts: create the plan's other tasks, then end your turn/);
      const taskId = /task_\w+/.exec(created)![0];
      const early = await call(boss, "assign_task", { taskId, workerName: "ada" });
      expect(early.isError).toBe(true);
      expect(text(early)).toMatch(/in a plan the human hasn't started yet\. End your turn/);
    } finally {
      await boss.close();
      await approving.close();
    }
  });

  it("asks before a blocked website is let through the sandbox, and remembers the answer", async () => {
    const sandboxSites = async () => ((await (await fetch(`${app.url}/api/settings`)).json()) as { sandbox: { allowedDomains: string[] } }).sandbox.allowedDomains;
    expect(text(await call(ada, "request_website", { domain: "registry.npmjs.org", why: "npm install" }))).toMatch(/already allowed/);
    const bad = await call(ada, "request_website", { domain: "https://api.stripe.com", why: "x" });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toMatch(/A website is a domain like api\.example\.com/);

    expect(text(await call(ada, "request_website", { domain: "API.Stripe.com", why: "The tests call Stripe's test API." }))).toMatch(/^Asked\./);
    expect(text(await call(ada, "request_website", { domain: "api.stripe.com", why: "Again." }))).toMatch(/hasn't answered about api\.stripe\.com yet/);
    const [item] = app.store.snapshot().actionItems.filter((i) => i.answer === null);
    expect(item).toMatchObject({
      agentId: "ada",
      question: "My commands are sandboxed, and api.stripe.com is blocked. The tests call Stripe's test API. Allow it?",
      website: { domain: "api.stripe.com" },
    });
    expect(item!.options!.map((o) => o.label)).toEqual(["Allow", "Keep blocked"]);

    app.tools.answer(item!.id, "Allow");
    expect(await sandboxSites()).toContain("api.stripe.com");
    expect(text(await call(ada, "request_website", { domain: "api.stripe.com", why: "Again." }))).toMatch(/already allowed/);

    // Keeping one blocked changes nothing, and so does dismissing.
    await call(ada, "request_website", { domain: "tracker.example.com", why: "Analytics." });
    app.tools.answer(app.store.snapshot().actionItems.find((i) => i.answer === null)!.id, "Keep blocked");
    await call(ada, "request_website", { domain: "cdn.example.com", why: "Fonts." });
    app.tools.dismiss(app.store.snapshot().actionItems.find((i) => i.answer === null)!.id);
    expect(await sandboxSites()).not.toEqual(expect.arrayContaining(["tracker.example.com"]));
    expect(await sandboxSites()).not.toContain("cdn.example.com");
    expect((await lead.listTools()).tools.map((t) => t.name)).not.toContain("request_website"); // no shell, no sandbox to ask past
  });

  it("tells every agent that asked for the same website what the human decided", async () => {
    const linus = await mcpClient(app, "linus");
    try {
      const notify = vi.spyOn(app.orchestrator, "notify");
      const heard = (domain: string) => notify.mock.calls.filter(([, from, said]) => from === "human" && said.includes(domain)).map(([id, , said]) => [id, said]);

      await call(ada, "request_website", { domain: "api.stripe.com", why: "The tests call Stripe." });
      expect(text(await call(linus, "request_website", { domain: "api.stripe.com", why: "Checkout needs it." }))).toBe(
        "Ada already asked the human about api.stripe.com. You'll hear the answer too, in a later turn. End your turn, or carry on with work that doesn't need it.",
      );
      expect(text(await call(linus, "request_website", { domain: "api.stripe.com", why: "Still." }))).toMatch(/^Ada already asked/);
      const open = app.store.snapshot().actionItems.filter((i) => i.answer === null);
      expect(open).toHaveLength(1); // one question for the human, not two
      expect(open[0]!.website).toEqual({ domain: "api.stripe.com", alsoAsked: ["linus"] });

      app.tools.answer(open[0]!.id, "Allow");
      const allowed = "The human allowed api.stripe.com. Run the command again; it can reach the site now.";
      expect(heard("api.stripe.com")).toEqual([
        ["ada", allowed],
        ["linus", allowed],
      ]);

      // Keeping one blocked reaches everyone too, with what the human said.
      await call(linus, "request_website", { domain: "tracker.example.com", why: "Analytics." });
      await call(ada, "request_website", { domain: "tracker.example.com", why: "Same." });
      app.tools.answer(app.store.snapshot().actionItems.find((i) => i.answer === null)!.id, "No, we don't send data there.");
      expect(heard("tracker.example.com").map(([id]) => id)).toEqual(["linus", "ada"]);
      expect(heard("tracker.example.com")[1]![1]).toMatch(/^The human kept tracker\.example\.com blocked\. They said: No, we don't send data there\./);
    } finally {
      await linus.close();
    }
  });

  it("won't push a branch whose history adds a secret", async () => {
    const created = text(await call(lead, "create_task", { title: "Add a dark mode toggle", description: "Header switch.", goal: "Ship it", acceptance: ["It works"], risk: "low" }));
    const taskId = /task_\w+/.exec(created)![0];
    await call(lead, "assign_task", { taskId, workerName: "ada" });
    const workspace = app.workspace as MemoryWorkspace;
    workspace.commit("feat/add-a-dark-mode-toggle", "Add dark mode toggle");
    const key = ["ghp", "_", "a1B2c3D4e5".repeat(4)].join(""); // built at runtime: this file never holds a whole token
    workspace.historyPatches.set("feat/add-a-dark-mode-toggle", `+++ b/src/theme.ts\n@@ -0,0 +1,1 @@\n+const token = "${key}";`);
    const pr = { title: "Add toggle", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "app.test.ts" }] };

    const refused = await call(ada, "open_pull_request", pr);
    expect(refused.isError).toBe(true);
    expect(text(refused)).toMatch(/^This branch adds what looks like a secret: a GitHub token in src\/theme\.ts line 1\./);
    expect(text(refused)).not.toContain(key);
    expect(app.store.task(taskId)?.prUrl).toBeNull();

    workspace.historyPatches.set("feat/add-a-dark-mode-toggle", "+++ b/src/theme.ts\n@@ -0,0 +1,1 @@\n+const token = process.env.TOKEN;");
    // A scan that fails isn't a clean one.
    const scan = vi.spyOn(workspace, "branchSecrets").mockRejectedValueOnce(new Error("git log failed: bad object"));
    const unscanned = await call(ada, "open_pull_request", pr);
    expect(text(unscanned)).toMatch(/^Cubicle couldn't scan feat\/add-a-dark-mode-toggle for secrets, so nothing was pushed \(git log failed: bad object\)\. Try again\./);
    expect(app.store.task(taskId)?.prUrl).toBeNull();
    scan.mockRestore();
    // Nor is a list of changes git couldn't give: a removed test could hide behind it.
    const changes = vi.spyOn(workspace, "changedFiles").mockRejectedValueOnce(new Error("git diff failed: bad object"));
    expect(text(await call(ada, "open_pull_request", pr))).toMatch(/^Cubicle couldn't list what feat\/add-a-dark-mode-toggle changes, so it can't check for removed tests \(git diff failed: bad object\)\./);
    expect(app.store.task(taskId)?.prUrl).toBeNull();
    changes.mockRestore();
    expect((await call(ada, "open_pull_request", pr)).isError).toBeFalsy();
  });

  it("turns ask_human into an action item", async () => {
    await call(ada, "ask_human", { question: "Business days or calendar days?" });
    expect(app.store.snapshot().actionItems).toMatchObject([{ agentId: "ada", question: "Business days or calendar days?", answer: null }]);
  });

  it("lets ask_human offer choices to click, and refuses ones that can't be told apart", async () => {
    const options = [
      { label: "Business days", description: "Skip weekends", recommended: true },
      { label: "Calendar days", description: "Count every day" },
    ];
    expect((await call(ada, "ask_human", { question: "Which days count?", options })).isError).toBeFalsy();
    expect(app.store.snapshot().actionItems).toMatchObject([{ question: "Which days count?", options }]);

    const one = await call(ada, "ask_human", { question: "Ship it?", options: [{ label: "Yes" }] });
    expect(one.isError).toBe(true);
    expect(text(one)).toMatch(/at least two options, or none/);
    const same = await call(ada, "ask_human", { question: "Ship it?", options: [{ label: "Yes" }, { label: "yes" }] });
    expect(text(same)).toMatch(/Two options are both "yes"/);
    const twoPicks = await call(ada, "ask_human", { question: "Ship it?", options: [{ label: "Yes", recommended: true }, { label: "No", recommended: true }] });
    expect(text(twoPicks)).toMatch(/Recommend at most one option/);
    expect(app.store.snapshot().actionItems).toHaveLength(1);
  });

  it("returns report_tests at once, and refuses a second report while Cubicle runs the tests", async () => {
    const ws = app.workspace as MemoryWorkspace;
    const margaret = await mcpClient(app, "margaret");
    try {
      const created = text(await call(lead, "create_task", { title: "Add a dark mode toggle", description: "Header switch.", goal: "Ship it", acceptance: ["It works"], risk: "low" }));
      const taskId = /task_\w+/.exec(created)![0];
      await call(lead, "assign_task", { taskId, workerName: "ada" });
      ws.commit("feat/add-a-dark-mode-toggle", "Add dark mode toggle", ["src/theme.ts"]);
      await call(ada, "open_pull_request", { title: "Add toggle", body: "Adds it.", tested: { commands: ["npm test"] }, criteria: [{ criterion: 1, met: true, evidence: "app.test.ts" }] });

      let finish!: (run: { exitCode: number; output: string }) => void;
      ws.nextRuns.set("Margaret", new Promise((resolve) => (finish = resolve))); // the run stays open until the test lets it end
      const first = await call(margaret, "report_tests", { result: "pass", notes: "Fine." });
      expect(first.isError).toBeFalsy();
      expect(text(first)).toBe("Cubicle is running `npm run build && npm test` now. You'll hear the result when it ends.");

      const second = await call(margaret, "report_tests", { result: "pass", notes: "Fine." });
      expect(second.isError).toBe(true);
      expect(text(second)).toBe(`Cubicle is already running the tests for ${taskId}. You'll be told when they finish.`);

      finish({ exitCode: 0, output: "ok" });
      await app.tools.whenTestsDone();
      expect(app.store.task(taskId)!.qa).toMatchObject({ passed: true, verified: true });
    } finally {
      await margaret.close();
    }
  });
});
