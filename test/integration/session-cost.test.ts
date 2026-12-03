// Two turns of one agent through the real Claude Code adapter (with the fake
// `claude`, which reports a resumed session's running total the way Claude
// Code does). The agent's spend is the session's total, not the sum of the
// totals each turn reported.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { createApp } from "../../src/server/app.js";
import { configSchema } from "../../src/shared/schemas.js";

const FAKE = fileURLToPath(new URL("../fixtures/fake-claude.mjs", import.meta.url));
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

it.skipIf(process.platform === "win32")("counts a resumed session's cost once, however many turns it takes", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-cost-")));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  writeFileSync(join(dir, "README.md"), "# test\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "First commit");
  const state = mkdtempSync(join(tmpdir(), "fake-claude-state-"));

  const app = await createApp({
    config: configSchema.parse({ workers: 1, env: { FAKE_STEP_MS: "10", FAKE_STATE_DIR: state } }),
    repoDir: dir,
    demo: false,
    port: 0,
    webRoot: null,
    claudeCommand: FAKE,
    prSyncMs: 60_000,
  });
  try {
    app.orchestrator.start();
    for (const ask of ["First request", "Second request", "Third request"]) {
      app.tools.humanMessage(ask);
      await app.orchestrator.whenIdle();
    }
    const lead = app.store.lead();
    expect(lead.sessionId).toBe("fake-session");
    // Three turns of $0.01 each: the fake reported 0.01, 0.02 and 0.03. Adding those up would say $0.06.
    expect(lead.costUsd).toBe(0.03);
    expect(lead.sessionCost).toEqual({ sessionId: "fake-session", usd: 0.03 });
  } finally {
    await app.close();
  }
}, 30_000);

it.skipIf(process.platform === "win32")("counts a failed turn's session total once too", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-cost-")));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  writeFileSync(join(dir, "README.md"), "# test\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "First commit");
  const state = mkdtempSync(join(tmpdir(), "fake-claude-state-"));

  const app = await createApp({
    config: configSchema.parse({ workers: 1, env: { FAKE_STEP_MS: "10", FAKE_STATE_DIR: state } }),
    repoDir: dir,
    demo: false,
    port: 0,
    webRoot: null,
    claudeCommand: FAKE,
    prSyncMs: 60_000,
  });
  try {
    app.orchestrator.start();
    for (const ask of ["First request", "Fail this turn", "Third request"]) {
      app.tools.humanMessage(ask);
      await app.orchestrator.whenIdle();
    }
    // The failed turn reported a total of 0.02. Taken as that turn's own cost, the lead would be at $0.05.
    expect(app.store.lead().costUsd).toBe(0.03);
  } finally {
    await app.close();
  }
}, 30_000);
