// An experimental AgentRuntime: runs each turn of an agent with OpenAI's
// Codex CLI (`codex exec --json`), resuming the agent's own Codex session so
// it remembers earlier turns. The agent reaches Cubicle only through the MCP
// server we configure, and Codex's own sandbox keeps it in its desk.
//
// Every flag and config key here was checked against github.com/openai/codex
// at rust-v0.173.0 and its docs. It has run against a fake `codex` in tests,
// never against the real CLI. docs/decisions/022-codex-runtime.md says what
// maps to what, and what's still unverified.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { isAuditor } from "../../shared/checkers.js";
import type { McpServer } from "../../shared/schemas.js";
import type { Role } from "../../shared/types.js";
import { agentEnv } from "./agent-env.js";
import { CodexParser } from "./codex-parser.js";
import type { AgentEvent, AgentRuntime, RuntimeSettings, TurnRequest } from "./types.js";

/** Our MCP server's name inside Codex. Its tools show up as calls to server "cubicle". */
export const MCP_SERVER_NAME = "cubicle";
/** The environment variable that carries the agent's MCP secret to Codex (never the command line). */
export const MCP_TOKEN_ENV = "CUBICLE_MCP_TOKEN";

const MAX_TURN_MS = 60 * 60_000;
/** How long Codex gets to end after SIGTERM before it's killed. */
const KILL_AFTER_MS = 3_000;
/** After Codex exits: how long to wait for the last of its output. */
const LAST_OUTPUT_MS = 1_000;

export interface CodexOptions {
  /** Path to the `codex` binary. */
  command?: string;
  /** The team's model. Claude model names are ignored: Codex would refuse them. */
  model?: string;
  /** Extra MCP servers from the config, each for the lead, the workers or both. */
  mcpServers?: Record<string, McpServer>;
  /** Extra environment variables for the codex process. */
  env?: Record<string, string>;
  /** Shell variables agents get even though they look secret. */
  passEnv?: string[];
  /** The shell environment agents start from (tests pass their own). */
  shellEnv?: Record<string, string | undefined>;
  /** Milliseconds between SIGTERM and SIGKILL when a turn is stopped (tests shorten it). */
  killAfterMs?: number;
}

/** The lead, the reviewer and the auditors read; builders and QA write. */
export function readsOnly(role: Role): boolean {
  return role === "lead" || isAuditor(role);
}

/** The extra servers this role gets (the same split as for Claude Code agents). */
export function serversFor(role: Role, servers: Record<string, McpServer> = {}): [string, McpServer][] {
  const as = readsOnly(role) ? "lead" : "worker";
  return Object.entries(servers).filter(([, s]) => s.for.includes(as));
}

/** Cubicle's model choices are Claude names by default ("sonnet"); Codex would fail on them, so they mean "Codex's default". */
export function codexModel(...choices: (string | null | undefined)[]): string | null {
  const model = choices.find((m) => m?.trim())?.trim();
  if (!model || /^(haiku|sonnet|opus)$/i.test(model) || /^claude/i.test(model)) return null;
  return model;
}

/** A TOML basic string, for a `-c key=value` override. JSON's escapes are TOML's, apart from DEL. */
export function tomlString(value: string): string {
  return JSON.stringify(value).replace(/\x7f/g, "\\u007f");
}

function tomlArray(values: string[]): string {
  return `[${values.map(tomlString).join(", ")}]`;
}

function tomlTable(entries: [string, string][]): string {
  return `{ ${entries.map(([k, v]) => `${tomlString(k)} = ${tomlString(v)}`).join(", ")} }`;
}

/**
 * The name of the variable that carries one secret value for an extra MCP
 * server. It ends in _TOKEN because Codex hides variables named like that from
 * the commands an agent runs (shell_environment_policy).
 */
function secretVar(server: string, index: number): string {
  return `CUBICLE_MCP_${server.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}_${index}_TOKEN`;
}

/**
 * The `-c` overrides that give an agent its MCP servers, and the variables
 * they read. Secrets (Cubicle's token, extra servers' header and env values)
 * go in the codex process's environment, never on its command line, where
 * other users on the machine could read them with `ps`.
 */
export function mcpOverrides(
  request: Pick<TurnRequest, "mcpUrl" | "mcpToken"> & { agent: Pick<TurnRequest["agent"], "role"> },
  extra: Record<string, McpServer> = {},
  /** Variables you set for the agents themselves: their commands keep seeing these. */
  configured: Record<string, string> = {},
): { args: string[]; env: Record<string, string> } {
  const args: string[] = [];
  const env: Record<string, string> = { [MCP_TOKEN_ENV]: request.mcpToken };
  const set = (key: string, value: string) => args.push("-c", `${key}=${value}`);

  const cubicle = `mcp_servers.${MCP_SERVER_NAME}`;
  set(`${cubicle}.url`, tomlString(request.mcpUrl));
  set(`${cubicle}.bearer_token_env_var`, tomlString(MCP_TOKEN_ENV));
  // Without Cubicle's tools the agent can do nothing useful: fail the turn rather than run without them.
  set(`${cubicle}.required`, "true");
  // `codex exec` cancels any tool call that asks for approval. Cubicle's server checks every call itself.
  set(`${cubicle}.default_tools_approval_mode`, tomlString("approve"));

  const hidden = new Set<string>();
  for (const [name, server] of serversFor(request.agent.role, extra)) {
    const key = `mcp_servers.${name}`;
    if ("command" in server) {
      set(`${key}.command`, tomlString(server.command));
      if (server.args.length > 0) set(`${key}.args`, tomlArray(server.args));
      const names = Object.keys(server.env);
      for (const variable of names) {
        env[variable] = server.env[variable] ?? "";
        if (!(variable in configured)) hidden.add(variable);
      }
      if (names.length > 0) set(`${key}.env_vars`, tomlArray(names));
    } else {
      set(`${key}.url`, tomlString(server.url));
      const headers = Object.entries(server.headers).map(([header, value], i): [string, string] => {
        env[secretVar(name, i)] = value;
        return [header, secretVar(name, i)];
      });
      if (headers.length > 0) set(`${key}.env_http_headers`, tomlTable(headers));
    }
  }
  // These are for the server. Codex passes its whole environment on to commands, whatever a secret is called (DATABASE_URL).
  if (hidden.size > 0) set("shell_environment_policy.exclude", tomlArray([...hidden].sort()));
  return { args, env };
}

/**
 * Folders a builder's commits write to, outside its desk. A desk is a git
 * worktree: its `.git` is a file pointing at the repo's git folder. Codex
 * keeps `.git` read-only inside a writable folder, and the folder that file
 * points to as well, so `git commit` would fail. These are the narrowest
 * folders a commit needs: the desk's own worktree folder, the repo's
 * objects, and the folder holding the desk's branch and its log
 * (refs/heads/feat for feat/<slug>), so `main` stays out of reach. Never
 * hooks or config, which run code outside the sandbox. Empty when the folder
 * isn't a worktree. A branch with no folder of its own gets no refs at all.
 */
export function gitWriteDirs(cwd: string): string[] {
  const dotGit = join(cwd, ".git");
  let pointer: string;
  try {
    if (!statSync(dotGit).isFile()) return [];
    pointer = readFileSync(dotGit, "utf8");
  } catch {
    return [];
  }
  const target = /^gitdir:\s*(.+)$/m.exec(pointer)?.[1]?.trim();
  if (!target) return [];
  const gitdir = isAbsolute(target) ? target : resolve(cwd, target);
  let common = dirname(dirname(gitdir)); // <repo>/.git/worktrees/<name> → <repo>/.git
  try {
    common = resolve(gitdir, readFileSync(join(gitdir, "commondir"), "utf8").trim());
  } catch {
    // No commondir file: assume the usual layout.
  }
  let branch = "";
  try {
    branch = /^ref:\s*refs\/heads\/(.+)$/m.exec(readFileSync(join(gitdir, "HEAD"), "utf8"))?.[1]?.trim() ?? "";
  } catch {
    // No HEAD: no branch to commit to.
  }
  const folder = branch.includes("/") ? dirname(branch) : null;
  const refs = folder ? [join(common, "refs", "heads", folder), join(common, "logs", "refs", "heads", folder)] : [];
  return [gitdir, join(common, "objects"), ...refs].filter((dir) => existsSync(dir));
}

/**
 * The `codex exec` arguments for one turn. The prompt goes in on stdin (the
 * final "-"). Safety, in Codex's own terms:
 * - Readers (lead, reviewer, auditors): `--sandbox read-only`.
 * - Builders (workers, QA): `--sandbox workspace-write` in their desk, plus
 *   the git folders a commit needs.
 * - No network for anyone, even with Cubicle's sandbox turned off: Codex has
 *   no per-command deny list we can set from here, so with a network a
 *   worker could `git push` or `gh pr merge`. Cubicle's allowed websites
 *   don't apply to Codex yet.
 * - Never `danger-full-access` or `--dangerously-bypass-approvals-and-sandbox`.
 * - Approvals never asked (there's no one to ask), so anything outside the
 *   sandbox is refused, not escalated.
 * - Your ~/.codex/config.toml and rules files are ignored, so they can't
 *   widen an agent's limits or add tools. A project's .codex/ isn't trusted.
 */
export function codexArgs(
  request: Pick<TurnRequest, "agent" | "brief" | "cwd">,
  mcpArgs: string[],
  options: Pick<CodexOptions, "model"> = {},
  writeDirs: string[] = [],
): string[] {
  const reader = readsOnly(request.agent.role);
  // request.spend (the cost profile) is ignored: its models and efforts are Claude's.
  const model = codexModel(request.agent.model, options.model);
  return [
    "exec",
    "--json",
    // Before `resume`: Codex takes --cd and --sandbox there, and uses them for the resumed session too.
    "--cd",
    request.cwd,
    "--sandbox",
    reader ? "read-only" : "workspace-write",
    ...(reader ? [] : writeDirs.flatMap((dir) => ["--add-dir", dir])),
    "--ignore-user-config",
    "--ignore-rules",
    "-c",
    `approval_policy=${tomlString("never")}`,
    ...(reader ? [] : ["-c", "sandbox_workspace_write.network_access=false"]),
    "-c",
    `web_search=${tomlString("disabled")}`,
    // Commands the agent runs don't see variables named like keys, secrets or tokens (the MCP secret included).
    "-c",
    "shell_environment_policy.ignore_default_excludes=false",
    "-c",
    `developer_instructions=${tomlString(request.brief)}`,
    ...mcpArgs,
    ...(model ? ["--model", model] : []),
    ...(request.agent.sessionId ? ["resume", request.agent.sessionId] : []),
    "-",
  ];
}

/**
 * The codex process's environment: your shell's minus what looks secret
 * (Claude Code's own variables included), plus CODEX_API_KEY when it's set,
 * the configured variables, and the MCP secrets.
 */
export function codexEnv(
  shell: Record<string, string | undefined>,
  passEnv: readonly string[] = [],
  configured: Record<string, string> = {},
  secrets: Record<string, string> = {},
): Record<string, string> {
  const wanted = new Set(passEnv.map((n) => n.toUpperCase()));
  const notClaude = Object.fromEntries(Object.entries(shell).filter(([name]) => !/^(CLAUDE|ANTHROPIC)_/i.test(name) || wanted.has(name.toUpperCase())));
  const { env } = agentEnv(notClaude, [...passEnv, "CODEX_API_KEY"], configured);
  return { ...env, ...configured, ...secrets };
}

/**
 * Runs each turn as one `codex exec` process and reads its JSONL. Unlike the
 * Claude Code runtime, a turn doesn't outlive Cubicle (no detach/reattach),
 * and messages can't reach an agent mid-turn (no deliver): they wait for its
 * next turn. Both are optional in the port.
 */
export class CodexRuntime implements AgentRuntime {
  readonly name = "codex";

  constructor(private options: CodexOptions = {}) {}

  configure(settings: RuntimeSettings) {
    this.options = {
      ...this.options,
      model: settings.model,
      mcpServers: settings.mcpServers ?? this.options.mcpServers,
      env: settings.env ?? this.options.env,
      // settings.sandbox doesn't apply: Codex agents never get a network (see codexArgs).
    };
  }

  async *runTurn(request: TurnRequest): AsyncIterable<AgentEvent> {
    const mcp = mcpOverrides(request, this.options.mcpServers, this.options.env);
    const writeDirs = readsOnly(request.agent.role) ? [] : gitWriteDirs(request.cwd);
    const args = codexArgs(request, mcp.args, this.options, writeDirs);
    const env = codexEnv(this.options.shellEnv ?? process.env, this.options.passEnv, this.options.env, mcp.env);

    const child = spawn(this.options.command ?? "codex", args, { cwd: request.cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let spawnError: NodeJS.ErrnoException | null = null;
    let stderr = "";
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    let killing: ReturnType<typeof setTimeout> | undefined;
    const exited = new Promise<number | null>((resolveExit) => {
      child.on("error", (error) => {
        spawnError = error;
        resolveExit(null);
      });
      child.on("close", (code) => resolveExit(code));
      child.on("exit", (code) => {
        clearTimeout(killing);
        // A process Codex left running can hold its output open, so "close" may never come.
        setTimeout(() => {
          lines.close();
          resolveExit(code);
        }, LAST_OUTPUT_MS).unref();
      });
    });
    child.stderr.on("data", (chunk: Buffer) => (stderr = `${stderr}${chunk.toString("utf8")}`.slice(-8000)));
    child.stdin.on("error", () => undefined); // it exited before reading the prompt: the exit says why
    child.stdin.end(request.prompt);

    const stop = () => {
      if (killing || child.exitCode !== null || child.signalCode !== null) return;
      child.kill("SIGTERM");
      // Kept after this turn is given up on: Codex must not go on working in a desk someone else may get.
      killing = setTimeout(() => child.kill("SIGKILL"), this.options.killAfterMs ?? KILL_AFTER_MS);
      killing.unref();
    };
    request.signal.addEventListener("abort", stop, { once: true });
    if (request.signal.aborted) stop();
    const limit = setTimeout(() => {
      stderr += `\nStopped after ${MAX_TURN_MS / 60_000} minutes.`;
      stop();
    }, MAX_TURN_MS);
    limit.unref();

    const parser = new CodexParser(request.cwd);
    let done: Extract<AgentEvent, { type: "done" }> | null = null;
    let failed: string | null = null;
    try {
      for await (const raw of lines) {
        for (const event of parser.feed(raw)) {
          if (event.type === "done") done = event;
          else if (event.type === "error") failed = event.message;
          else yield event;
        }
      }
      const code = await exited;
      if (done && !failed) {
        yield done;
        return;
      }
      const notFound = (spawnError as NodeJS.ErrnoException | null)?.code === "ENOENT";
      const message = request.signal.aborted
        ? "Stopped"
        : (failed ??
          (notFound ? "Codex isn't installed or isn't on PATH." : parser.lastError || lastLine(stderr) || `codex exited with code ${code}`));
      yield { type: "error", message };
      yield { type: "done", costUsd: null, sessionTotal: true, ...(done?.tokens ? { tokens: done.tokens } : {}), summary: null };
    } finally {
      request.signal.removeEventListener("abort", stop);
      clearTimeout(limit);
      stop(); // the reader stopped early (paused, restarted): don't leave codex running
    }
  }
}

function lastLine(text: string): string {
  return text.trim().split("\n").filter(Boolean).pop()?.slice(0, 300) ?? "";
}
