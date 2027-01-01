// .cubicle/config.json edited by hand while Cubicle runs. Saving from the app
// writes only what the app changed, and leaves the rest of the file alone.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { type App, createApp } from "../../src/server/app.js";
import { configPath, loadConfig, saveConfig } from "../../src/server/config.js";
import { type CubicleConfig, configSchema, type Settings } from "../../src/shared/schemas.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
let app: App;
let dir: string;
afterEach(() => app.close());

/** An office started from `config`; `edit` then changes the file by hand. */
async function office(config: Record<string, unknown>) {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-config-")));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  git(dir, "commit", "-q", "--allow-empty", "-m", "First commit");
  saveConfig(dir, configSchema.parse(config));
  app = await createApp({ config: loadConfig(dir), repoDir: dir, demo: false, port: 0, webRoot: null, claudeCommand: "/nonexistent/claude", prSyncMs: 60_000 });
}
const edit = (change: (config: CubicleConfig) => CubicleConfig) => saveConfig(dir, change(loadConfig(dir)));

async function saveSettings(change: (form: Settings) => Settings) {
  const url = `${app.url.replace("localhost", "127.0.0.1")}/api/settings`;
  const form = change((await (await fetch(url)).json()) as Settings);
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Origin: new URL(url).origin }, body: JSON.stringify(form) });
}

it("keeps hand edits when Settings is saved, and saves what the form changed", async () => {
  await office({ env: { A_KEY: "a" }, mcpServers: { old: { command: "old" } } });
  edit((c) => ({
    ...c,
    nudgeAfterMinutes: 25,
    agentBudgetUsd: 9,
    env: { A_KEY: "a2", B_KEY: "b" },
    mcpServers: { ...c.mcpServers, docs: { command: "docs", args: [], env: {} } },
    sandbox: { ...c.sandbox, allowedDomains: [...c.sandbox.allowedDomains, "hand.example.com"] },
  }));
  const res = await saveSettings((form) => ({
    ...form,
    turnBudgetUsd: 2,
    mcpServers: {},
    env: { ...form.env, C_KEY: "c" },
    sandbox: { ...form.sandbox, allowedDomains: [...form.sandbox.allowedDomains, "form.example.com"] },
  }));
  expect(res.status).toBe(200);
  const saved = loadConfig(dir);
  expect(saved).toMatchObject({ nudgeAfterMinutes: 25, agentBudgetUsd: 9, turnBudgetUsd: 2, env: { A_KEY: "a2", B_KEY: "b", C_KEY: "c" } });
  expect(Object.keys(saved.mcpServers)).toEqual(["docs"]); // the form removed "old" and never knew "docs"
  expect(saved.sandbox.allowedDomains).toEqual(expect.arrayContaining(["hand.example.com", "form.example.com"]));
});

it("keeps hand edits when you allow a website", async () => {
  await office({});
  edit((c) => ({ ...c, nudgeAfterMinutes: 25 }));
  const item = app.store.addActionItem("ada", "Allow docs.example.com?", undefined, { website: { domain: "docs.example.com" } });
  app.tools.answer(item.id, "Allow");
  const saved = loadConfig(dir);
  expect(saved.nudgeAfterMinutes).toBe(25);
  expect(saved.sandbox.allowedDomains).toContain("docs.example.com");
});

it("leaves a half-edited file alone, and says so", async () => {
  await office({});
  writeFileSync(configPath(dir), '{ "workers": 2,');
  const res = await saveSettings((form) => ({ ...form, officeName: "HQ" }));
  expect(res.status).toBe(400);
  expect(await res.text()).toContain("isn't valid JSON");
  expect(app.store.snapshot().officeName ?? null).toBeNull(); // nothing was applied either
  const item = app.store.addActionItem("ada", "Allow docs.example.com?", undefined, { website: { domain: "docs.example.com" } });
  app.tools.answer(item.id, "Allow");
  expect(app.store.snapshot().messages.at(-1)!.text).toMatch(/docs\.example\.com is allowed until Cubicle closes.*isn't valid JSON/s);
  expect(readFileSync(configPath(dir), "utf8")).toBe('{ "workers": 2,');
});
