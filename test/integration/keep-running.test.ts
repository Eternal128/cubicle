// The whole app, closed in the middle of a turn and started again: the agent
// keeps working while Cubicle is closed, and is picked back up at the next start.
// A temp git repo and the fake `claude` (no network, no model).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/server/app.js";
import { configSchema } from "../../src/shared/schemas.js";

const FAKE = fileURLToPath(new URL("../fixtures/fake-claude.mjs", import.meta.url));
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-keep-")));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  writeFileSync(join(dir, "README.md"), "# test\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "First commit");
  return dir;
}

const open = (dir: string, env: Record<string, string> = {}) =>
  createApp({
    config: configSchema.parse({ workers: 1, env }),
    repoDir: dir,
    demo: false,
    port: 0,
    webRoot: null,
    claudeCommand: FAKE,
    prSyncMs: 60_000,
  });

describe.skipIf(process.platform === "win32")("closing Cubicle while an agent works", () => {
  it("lets the agent finish, then picks it up at the next start", async () => {
    const dir = repo();
    const first = await open(dir, { FAKE_STEP_MS: "1500" });
    first.orchestrator.start();
    first.tools.humanMessage("Plan something");
    await vi.waitFor(() => expect(first.store.lead().status).toBe("working"), { timeout: 5000, interval: 20 });
    const token = first.mcpToken("lead");
    const idle = first.mcpToken("ada");
    await first.close({ keepAgents: true });

    // The secret survives, so the agent can still reach its tools after the restart.
    const secrets = join(dir, ".cubicle", "secrets.json");
    expect(JSON.parse(readFileSync(secrets, "utf8")).lead).toBe(token);
    expect(statSync(secrets).mode & 0o077).toBe(0);

    const second = await open(dir);
    expect(second.resumed).toEqual(["Dr. Deadline"]);
    expect(second.store.snapshot().resumed?.names).toEqual(["Dr. Deadline"]);
    expect(second.mcpToken("lead")).toBe(token);
    // Ada wasn't in a turn: her old secret stops working, here and on disk.
    const asAda = await fetch(`${second.url}/mcp/ada`, { method: "POST", headers: { authorization: `Bearer ${idle}` }, body: "{}" });
    expect(asAda.status).toBe(401);
    expect(readFileSync(secrets, "utf8")).not.toContain(idle);
    await second.orchestrator.whenIdle();
    const lead = second.store.lead();
    expect(lead.turns).toBe(1);
    expect(lead.costUsd).toBeGreaterThan(0);
    expect(second.store.snapshot().log.some((l) => l.text === "Kept working while Cubicle was closed")).toBe(true);
    expect(second.store.snapshot().log.some((l) => l.kind === "result" && l.agentId === "lead")).toBe(true);
    await second.close();

    // Read to the end: a third start has nothing to pick up.
    const third = await open(dir);
    expect(third.resumed).toEqual([]);
    expect(third.mcpToken("lead")).not.toBe(token); // the turn is over, so its secret is too
    await third.close();
  });

  it("stops the agents on a normal close", async () => {
    const dir = repo();
    const app = await open(dir, { FAKE_STEP_MS: "5000" });
    app.orchestrator.start();
    app.tools.humanMessage("Plan something");
    await vi.waitFor(() => expect(app.store.lead().status).toBe("working"), { timeout: 5000, interval: 20 });
    await app.close();
    const again = await open(dir); // straight away: the stopped turn must not be picked up
    expect(again.resumed).toEqual([]);
    await again.close();
    expect(existsSync(join(dir, ".cubicle", "runs"))).toBe(true);
  });
});
