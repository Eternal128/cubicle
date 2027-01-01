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

describe.skipIf(process.platform === "win32")("stopping a Claude Code turn", () => {
  it("stops a turn whose runner isn't up yet: Claude Code never starts", async () => {
    const command = fakeCli(`writeFileSync("started", String(process.pid)); process.stdin.resume(); setTimeout(() => process.exit(), 8000);`);
    const runtime = new ClaudeCodeRuntime({ runsDir: join(dir, "runs"), command, flags });
    const controller = new AbortController();
    const events = collect(runtime.runTurn(request(controller.signal)));
    controller.abort(); // the runner was spawned a moment ago: it has written no pid
    // Ends when the runner has: on its own only if it found the stop.
    expect(await events).toContainEqual({ type: "error", message: "Stopped" });
    expect(existsSync(join(dir, "started"))).toBe(false);
  }, 20_000);

  it("kills a Claude Code that ignores being asked to stop", async () => {
    const command = fakeCli(`process.on("SIGTERM", () => {}); writeFileSync("pid", String(process.pid)); setTimeout(() => process.exit(), 30000);`);
    const { runner, ended } = startRunner({ command, killAfterMs: 50 });
    const pid = await pidIn("pid");
    process.kill(-runner.pid!, "SIGTERM");
    await ended;
    await until(() => expect(alive(pid)).toBe(false));
  }, 20_000);

  it("ends the turn when Claude Code exits, though a process it left still holds its output", async () => {
    const command = fakeCli(`const left = spawn("sleep", ["30"], { stdio: "inherit", detached: true }); left.unref(); writeFileSync("left", String(left.pid)); console.log(JSON.stringify({ type: "result", subtype: "success", result: "ok" })); process.exitCode = 0; process.stdin.destroy();`);
    const { run, ended } = startRunner({ command });
    const left = await pidIn("left");
    await ended;
    expect(alive(left)).toBe(true); // the turn ended first
    expect(JSON.parse(readFileSync(join(run, "exit.json"), "utf8"))).toMatchObject({ code: 0 });
    expect(readFileSync(join(run, "out.jsonl"), "utf8")).toContain('"ok"');
  }, 20_000);
});

describe.skipIf(process.platform === "win32")("a run left behind by a crash or a reboot", () => {
  it("neither follows nor kills another program that now has the runner's pid", async () => {
    // Its own process group, like most programs; it answers when it's spoken to.
    const other = spawn(process.execPath, ["-e", "process.on('message', () => process.send('still here')); process.send('up')"], { detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"] });
    pids.push(other.pid!);
    await new Promise((resolve) => other.once("message", resolve));
    const run = join(dir, "runs", "1-ada-abc123");
    mkdirSync(run, { recursive: true });
    writeFileSync(join(run, "spec.json"), JSON.stringify({ agentId: "ada", cwd: dir }));
    writeFileSync(join(run, "runner.pid"), String(other.pid));

    const runtime = new ClaudeCodeRuntime({ runsDir: join(dir, "runs"), flags });
    const controller = new AbortController();
    const [left] = runtime.reattach();
    const events = collect(left!.follow(controller.signal));
    const first = await Promise.race([events.then(() => "ended"), new Promise((resolve) => setTimeout(() => resolve("still following"), 3_000))]);
    controller.abort();
    const reply = new Promise((resolve) => {
      other.once("message", resolve);
      other.once("exit", () => resolve("killed"));
    });
    if (other.connected) other.send("there?");
    expect(await reply).toBe("still here");
    expect(first).toBe("ended");

    // Stopping such a run mustn't touch the program either.
    const stopped = new AbortController();
    stopped.abort();
    await collect(left!.follow(stopped.signal));
    const again = new Promise((resolve) => {
      other.once("message", resolve);
      other.once("exit", () => resolve("killed"));
    });
    other.send("there?");
    expect(await again).toBe("still here");
  }, 20_000);

  it("skips a run whose spec.json is empty or cut off, and still finds the others", () => {
    const runs = join(dir, "runs");
    for (const [name, text] of [["1-ada-aaa", ""], ["2-ada-bbb", '{"agentId":"a'], ["3-ada-ccc", '{"agentId":7}'], ["4-bob-ddd", JSON.stringify({ agentId: "bob", cwd: dir })]] as const) {
      mkdirSync(join(runs, name), { recursive: true });
      writeFileSync(join(runs, name, "spec.json"), text);
    }
    expect(new ClaudeCodeRuntime({ runsDir: runs, flags }).reattach().map((r) => r.agentId)).toEqual(["bob"]);
  });
});

describe.skipIf(process.platform === "win32")("stopping a Codex turn", () => {
  it("kills a Codex that ignores being asked to stop", async () => {
    const command = fakeCli(`process.on("SIGTERM", () => {}); writeFileSync("pid", String(process.pid)); setTimeout(() => process.exit(), 30000);`);
    const controller = new AbortController();
    const events = collect(new CodexRuntime({ command, killAfterMs: 50 }).runTurn(request(controller.signal)));
    const pid = await pidIn("pid");
    controller.abort();
    expect(await events).toContainEqual({ type: "error", message: "Stopped" });
    expect(alive(pid)).toBe(false);
  }, 20_000);

  it("ends the turn when Codex exits, though a process it left still holds its output", async () => {
    const command = fakeCli(`const left = spawn("sleep", ["30"], { stdio: "inherit", detached: true }); left.unref(); writeFileSync("left", String(left.pid)); console.log(JSON.stringify({ type: "turn.completed" })); process.stdin.destroy();`);
    const events = await collect(new CodexRuntime({ command }).runTurn(request(new AbortController().signal)));
    expect(events.at(-1)).toMatchObject({ type: "done" });
    expect(alive(await pidIn("left"))).toBe(true);
  }, 20_000);
});
