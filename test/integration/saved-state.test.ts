// .cubicle/state.json that can't be read back. It may hold a whole board, so
// it's kept under another name and you're told, never silently replaced.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { FilePersistence } from "../../src/server/persistence.js";
import { parseSavedState } from "../../src/server/saved-state.js";
import { configSchema } from "../../src/shared/schemas.js";
import { demoApp } from "../helpers.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const folder = () => mkdtempSync(join(tmpdir(), "cubicle-state-"));
const keptIn = (dir: string) => readdirSync(dir).filter((f) => f.startsWith("state.corrupt-"));

/** What the first release (1.0) saved: none of the fields added since. */
const FIRST_RELEASE = {
  repoName: "shop",
  running: false,
  demo: false,
  agents: [{ id: "ada", name: "Ada", role: "worker", status: "off", activity: null, taskId: "task_1", branch: "feat/dark", sessionId: "s1", costUsd: 1.5, turns: 3 }],
  tasks: [{ id: "task_1", title: "Dark mode", description: "Add it.", status: "in_progress", assigneeId: "ada", branch: "feat/dark", prUrl: null, note: null, createdAt: 1, updatedAt: 2 }],
  messages: [{ id: "msg_1", from: "human", to: "lead", text: "Hi", at: 1 }],
  actionItems: [{ id: "ask_1", agentId: "ada", question: "Blue?", answer: null, at: 1 }],
  log: [{ id: "log_1", agentId: "ada", kind: "text", text: "Hello", at: 1 }],
};

describe("saved state that can't be used", () => {
  it.each([
    ["cut short", JSON.stringify(FIRST_RELEASE).slice(0, 300), /it isn't valid JSON/],
    ["empty", "", /it isn't valid JSON/],
    ["not a state", "[]", /couldn't read its saved state/],
    ["holding a broken task", JSON.stringify({ ...FIRST_RELEASE, tasks: [{ id: 7 }] }), /tasks\.0\.id/],
  ])("is kept when %s, and the start is fresh", (_what, contents, reason) => {
    const dir = folder();
    writeFileSync(join(dir, "state.json"), contents);
    const persistence = new FilePersistence(dir);
    const store = Store.load(initialState("shop", 1, false), persistence);
    store.saveNow();
    expect(store.tasks()).toEqual([]);
    expect(persistence.notice).toMatch(reason);
    const [kept, ...more] = keptIn(dir);
    expect(more).toEqual([]);
    expect(persistence.notice).toContain(`.cubicle/${kept}`);
    expect(readFileSync(join(dir, kept!), "utf8")).toBe(contents);
  });

  it("stops the start when the file is there but can't be opened", () => {
    const dir = folder();
    mkdirSync(join(dir, "state.json")); // reading a folder fails, whoever runs the test
    expect(() => Store.load(initialState("shop", 1, false), new FilePersistence(dir))).toThrow(/EISDIR/);
  });

  it("is told to you in the chat when the office opens", async () => {
    const repo = realpathSync(folder());
    git(repo, "init", "-q", "-b", "main");
    git(repo, "config", "user.email", "test@example.com");
    git(repo, "config", "user.name", "Test");
    git(repo, "commit", "-q", "--allow-empty", "-m", "First commit");
    mkdirSync(join(repo, ".cubicle"));
    writeFileSync(join(repo, ".cubicle", "state.json"), "{");
    const app = await createApp({ config: configSchema.parse({}), repoDir: repo, demo: false, port: 0, webRoot: null, claudeCommand: "/nonexistent/claude" });
    try {
      expect(app.stateNotice).toContain("couldn't read its saved state");
      expect(app.store.snapshot().messages.map((m) => m.text)).toEqual([app.stateNotice]);
    } finally {
      await app.close();
    }
  });
});

describe("saved state that can be used", () => {
  it("is read as the first release wrote it", () => {
    const dir = folder();
    writeFileSync(join(dir, "state.json"), JSON.stringify(FIRST_RELEASE));
    const persistence = new FilePersistence(dir);
    const store = Store.load(initialState("shop", 1, false), persistence);
    expect(persistence.notice).toBeNull();
    expect(store.agent("ada")).toMatchObject({ taskId: "task_1", costUsd: 1.5, turns: 3 });
    expect(store.task("task_1")).toMatchObject({ title: "Dark mode", status: "in_progress" });
  });

  it("is what a whole run of the scripted team leaves behind", async () => {
    const app = await demoApp({ approvePlans: true });
    try {
      app.orchestrator.start();
      app.tools.humanMessage("Add dark mode and a shipping estimate");
      await app.orchestrator.whenIdle();
      const plan = app.store.snapshot().actionItems.find((i) => i.plan)!;
      app.tools.answer(plan.id, "Start");
      await app.orchestrator.whenIdle();
      const state = JSON.parse(JSON.stringify(app.store.snapshot())) as Record<string, unknown>;
      expect(app.store.tasks().length).toBeGreaterThan(0);
      expect(parseSavedState(JSON.stringify(state))).toEqual(state);
    } finally {
      await app.close();
    }
  });

  it("keeps fields it doesn't know, from a newer release", () => {
    const dir = folder();
    writeFileSync(join(dir, "state.json"), JSON.stringify({ ...FIRST_RELEASE, tasks: [{ ...FIRST_RELEASE.tasks[0], addedLater: { a: 1 } }] }));
    expect(Store.load(initialState("shop", 1, false), new FilePersistence(dir)).task("task_1")).toMatchObject({ addedLater: { a: 1 } });
  });
});
