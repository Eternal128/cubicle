// Stopping a turn and ending it, with real processes: the detached runner, a
// stand-in for Claude Code or Codex, and pids. Every wait is for something that
// happens (a process ends, a file appears), never for a length of time.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClaudeCodeRuntime } from "../../src/server/runtime/claude-code.js";
import { CodexRuntime } from "../../src/server/runtime/codex.js";
import type { AgentEvent, TurnRequest } from "../../src/server/runtime/types.js";
import type { Agent } from "../../src/shared/types.js";

const RUNNER = fileURLToPath(new URL("../../src/server/runtime/runner.ts", import.meta.url));
const flags = { effort: false, excludeDynamic: false, pluginDir: false };
let dir: string;
const pids: number[] = [];

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-stop-")));
});
afterEach(() => {
  for (const pid of pids.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Already gone, as it should be.
    }
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

/** A stand-in CLI: writes its pid to `pid`, then runs `body`. */
function fakeCli(body: string): string {
  const path = join(dir, "fake.mjs");
  writeFileSync(path, `#!/usr/bin/env node\nimport { spawn } from "node:child_process";\nimport { writeFileSync } from "node:fs";\n${body}\n`, { mode: 0o755 });
  return path;
}

const request = (signal: AbortSignal): TurnRequest => ({
  agent: { id: "ada", name: "Ada", role: "worker", model: null, sessionId: null } as Agent,
  prompt: "hi",
  brief: "b",
  cwd: dir,
  mcpUrl: "http://127.0.0.1:1/mcp/ada",
  mcpToken: "t",
  budgetUsd: 1,
  skills: false,
  signal,
});

async function collect(events: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const until = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 20 });
async function pidIn(name: string): Promise<number> {
  await until(() => expect(existsSync(join(dir, name)) && readFileSync(join(dir, name), "utf8")).toMatch(/^\d+$/));
  const pid = Number(readFileSync(join(dir, name), "utf8"));
  pids.push(pid);
  return pid;
}

/** Writes a run folder and starts its runner, as ClaudeCodeRuntime does. */
function startRunner(spec: Record<string, unknown>, files: Record<string, string> = {}): { run: string; runner: ChildProcess; ended: Promise<unknown> } {
  const run = join(dir, "runs", "1-ada-abc123");
  mkdirSync(run, { recursive: true });
  writeFileSync(join(run, "spec.json"), JSON.stringify({ agentId: "ada", args: [], cwd: dir, env: {}, prompt: "hi", maxMs: 60_000, ...spec }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(run, name), text);
  const runner = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", RUNNER, run], { detached: true, stdio: "ignore" });
  pids.push(runner.pid!);
  return { run, runner, ended: new Promise((resolve) => runner.on("exit", resolve)) };
}


describe.skipIf(process.platform === "win32")("a run left behind by a crash or a reboot", () => {
  it("skips a run whose spec.json is empty or cut off, and still finds the others", () => {
    const runs = join(dir, "runs");
    for (const [name, text] of [["1-ada-aaa", ""], ["2-ada-bbb", '{"agentId":"a'], ["3-ada-ccc", '{"agentId":7}'], ["4-bob-ddd", JSON.stringify({ agentId: "bob", cwd: dir })]] as const) {
      mkdirSync(join(runs, name), { recursive: true });
      writeFileSync(join(runs, name, "spec.json"), text);
    }
    expect(new ClaudeCodeRuntime({ runsDir: runs, flags }).reattach().map((r) => r.agentId)).toEqual(["bob"]);
  });
});

