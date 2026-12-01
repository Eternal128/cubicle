// The desk console: you run a command in an agent's desk (a worker's
// worktree, or the repo for the lead) and watch the output, like a terminal
// next to the agent. Each run is a plain child process; output is kept in
// memory (the last 2000 lines) and read by polling. Localhost-only, like the
// rest of Cubicle's API.
import { type ChildProcess, spawn } from "node:child_process";
import { appendOutput, type ConsoleHost, type ConsoleRead, type ConsoleSummary, readSince } from "./core/console-text.js";
import { newId } from "./core/store.js";
import { agentEnv } from "./runtime/agent-env.js";

const MAX_RUNNING_PER_AGENT = 3;
const MAX_RUN_MS = 30 * 60_000;
const KEEP_FINISHED = 20;

interface Run {
  id: string;
  agentId: string;
  command: string;
  cwd: string;
  lines: string[];
  partial: string;
  dropped: number;
  done: boolean;
  exitCode: number | null;
  child: ChildProcess | null;
  timer: ReturnType<typeof setTimeout> | null;
}

export class Consoles implements ConsoleHost {
  private runs = new Map<string, Run>();

  /**
   * @param env What commands get: the same as agents (your shell minus its
   * secrets, plus what you configured), since a desk holds agent-written code.
   */
  constructor(private readonly env: () => Record<string, string> = () => agentEnv(process.env).env) {}

  start(agentId: string, command: string, cwd: string): ConsoleSummary {
    const running = [...this.runs.values()].filter((r) => r.agentId === agentId && !r.done);
    if (running.length >= MAX_RUNNING_PER_AGENT) throw new Error(`${MAX_RUNNING_PER_AGENT} commands are already running here. Stop one first.`);
    const run: Run = { id: newId("run"), agentId, command, cwd, lines: [], partial: "", dropped: 0, done: false, exitCode: null, child: null, timer: null };
    const shell = process.platform === "win32" ? { cmd: "cmd.exe", args: ["/d", "/s", "/c", command] } : { cmd: "/bin/sh", args: ["-c", command] };
    const child = spawn(shell.cmd, shell.args, {
      cwd,
      env: { ...this.env(), FORCE_COLOR: "0", CI: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32", // its own process group, so Stop ends everything it started
    });
    run.child = child;
    const onData = (chunk: Buffer) => appendOutput(run, chunk.toString());
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", (error) => appendOutput(run, `${error.message}\n`));
    child.on("close", (code) => {
      appendOutput(run, "", true);
      run.done = true;
      run.exitCode = code;
      run.child = null;
      if (run.timer) clearTimeout(run.timer);
      this.prune(agentId);
    });
    run.timer = setTimeout(() => {
      appendOutput(run, "\n(Stopped after 30 minutes.)\n");
      this.stop(run.id);
    }, MAX_RUN_MS);
    run.timer.unref?.();
    this.runs.set(run.id, run);
    return summary(run);
  }

  read(id: string, since: number): ConsoleRead {
    const run = this.runs.get(id);
    if (!run) throw new Error(`Unknown console run ${id}`);
    return { ...readSince(run, since), done: run.done, exitCode: run.exitCode };
  }

  stop(id: string) {
    const run = this.runs.get(id);
    if (!run?.child?.pid) return;
    try {
      if (process.platform === "win32") run.child.kill();
      else process.kill(-run.child.pid, "SIGTERM");
    } catch {
      run.child.kill("SIGTERM");
    }
  }

  list(agentId: string): ConsoleSummary[] {
    return [...this.runs.values()].filter((r) => r.agentId === agentId).map(summary);
  }

  stopAll() {
    for (const id of this.runs.keys()) this.stop(id);
  }

  private prune(agentId: string) {
    const finished = [...this.runs.values()].filter((r) => r.agentId === agentId && r.done);
    for (const run of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED))) this.runs.delete(run.id);
  }
}

const summary = (r: Run): ConsoleSummary => ({ id: r.id, command: r.command, cwd: r.cwd, done: r.done, exitCode: r.exitCode });
