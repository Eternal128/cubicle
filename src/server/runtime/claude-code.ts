// The real AgentRuntime: runs one turn of an agent with the Claude Code CLI in
// headless mode, resuming the agent's own session so it remembers earlier
// turns. The agent reaches Cubicle only through the MCP server we pass in, and
// can use only the tools on its role's allow-list.
import type { McpServer } from "../../shared/schemas.js";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Role } from "../../shared/types.js";
import { StreamParser } from "./stream-parser.js";
import type { AgentEvent, AgentRuntime, RuntimeSettings, TurnRequest } from "./types.js";

/** Our MCP server's name inside Claude Code. Tools appear as mcp__cubicle__<tool>. */
export const MCP_SERVER_NAME = "cubicle";

const READ_ONLY = ["Read", "Glob", "Grep", "TodoWrite"];

/** The lead plans. It can read the repo and use Cubicle's tools, nothing else. */
const LEAD_TOOLS = [...READ_ONLY, `mcp__${MCP_SERVER_NAME}`];

/** Workers build. Edits are limited to their worktree (the cwd) by acceptEdits mode. */
const WORKER_TOOLS = [
  ...READ_ONLY,
  "Edit",
  "MultiEdit",
  "Write",
  `mcp__${MCP_SERVER_NAME}`,
  "Bash(git status:*)",
  "Bash(git diff:*)",
  "Bash(git add:*)",
  "Bash(git commit:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(ls:*)",
  "Bash(npm test:*)",
  "Bash(npm run:*)",
  "Bash(npm install:*)",
  "Bash(npm ci:*)",
  "Bash(pnpm test:*)",
  "Bash(pnpm run:*)",
  "Bash(pnpm install:*)",
  "Bash(yarn test:*)",
  "Bash(yarn run:*)",
  "Bash(npx tsc:*)",
  "Bash(npx vitest:*)",
  "Bash(python -m pytest:*)",
  "Bash(pytest:*)",
  "Bash(cargo test:*)",
  "Bash(go test:*)",
];

/** Never allowed, whatever the config says. */
const ALWAYS_DENIED = ["Bash(git push:*)", "Bash(git merge:*)", "Bash(gh pr merge:*)", "Bash(rm -rf:*)", "WebFetch", "WebSearch"];

/** Commits and PRs carry no AI attribution (AGENTS.md). */
const SETTINGS = JSON.stringify({ includeCoAuthoredBy: false, attribution: { commit: "", pr: "" } });

export interface ClaudeCodeOptions {
  /** Path to the `claude` binary. */
  command?: string;
  model?: string;
  /** Extra allow rules for workers, from .cubicle/config.json. */
  workerAllowedTools?: string[];
  /** Extra MCP servers from the config, each for the lead, the workers or both. */
  mcpServers?: Record<string, McpServer>;
  /** Extra environment variables for the claude process. */
  env?: Record<string, string>;
}

/** The extra servers this role gets. */
export function serversFor(role: Role, servers: Record<string, McpServer> = {}): [string, McpServer][] {
  return Object.entries(servers).filter(([, s]) => s.for.includes(role));
}

/** Claude Code's MCP config for one agent: Cubicle's server with the agent's secret, plus any extra servers for its role. */
export function mcpConfig(request: Pick<TurnRequest, "mcpUrl" | "mcpToken"> & { agent?: Pick<TurnRequest["agent"], "role"> }, extra: Record<string, McpServer> = {}): string {
  const servers: Record<string, unknown> = {};
  for (const [name, s] of request.agent ? serversFor(request.agent.role, extra) : []) {
    servers[name] = "command" in s ? { type: "stdio", command: s.command, args: s.args, env: s.env } : { type: "http", url: s.url, headers: s.headers };
  }
  servers[MCP_SERVER_NAME] = { type: "http", url: request.mcpUrl, headers: { Authorization: `Bearer ${request.mcpToken}` } };
  return JSON.stringify({ mcpServers: servers });
}

/**
 * The CLI arguments for one turn. `mcpConfigPath` is a file holding
 * mcpConfig(): the secret goes in a private file, never on the command line
 * where other users on the machine could read it with `ps`.
 */
export function claudeArgs(request: Omit<TurnRequest, "signal" | "prompt" | "mcpToken">, mcpConfigPath: string, options: ClaudeCodeOptions = {}): string[] {
  const role: Role = request.agent.role;
  const extraServers = serversFor(role, options.mcpServers).map(([name]) => `mcp__${name}`);
  const allowed = role === "lead" ? [...LEAD_TOOLS, ...extraServers] : [...WORKER_TOOLS, ...(options.workerAllowedTools ?? []), ...extraServers];
  const denied = role === "lead" ? [...ALWAYS_DENIED, "Edit", "MultiEdit", "Write", "NotebookEdit", "Bash"] : ALWAYS_DENIED;

  return [
    "-p",
    // Input stays open for the whole turn, so messages can reach the agent mid-turn;
    // Claude Code echoes each one back when it picks it up.
    "--input-format",
    "stream-json",
    "--replay-user-messages",
    "--output-format",
    "stream-json",
    "--verbose",
    "--append-system-prompt",
    request.brief,
    "--mcp-config",
    mcpConfigPath,
    "--strict-mcp-config",
    "--permission-mode",
    role === "lead" ? "default" : "acceptEdits",
    "--allowedTools",
    ...allowed,
    "--disallowedTools",
    ...denied,
    "--max-budget-usd",
    request.budgetUsd.toFixed(2),
    "--settings",
    SETTINGS,
    ...(request.agent.model || options.model ? ["--model", (request.agent.model || options.model)!] : []),
    ...(request.agent.sessionId ? ["--resume", request.agent.sessionId] : []),
  ];
}

/** One stream-json input line: a user message. */
export function inputLine(text: string): string {
  return `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text }] } })}\n`;
}

/** A running turn's input: messages delivered mid-turn wait here until Claude Code echoes them. */
interface LiveTurn {
  write: (line: string) => void;
  /** Ids of delivered messages not yet picked up, oldest first. */
  unseen: string[];
  /** True once the input is closed: the turn is finishing and takes no more messages. */
  closed: boolean;
}

export class ClaudeCodeRuntime implements AgentRuntime {
  readonly name = "claude-code";
  private live = new Map<string, LiveTurn>();

  deliver(agentId: string, messageId: string, text: string): boolean {
    const turn = this.live.get(agentId);
    if (!turn || turn.closed) return false;
    turn.unseen.push(messageId);
    turn.write(inputLine(text));
    return true;
  }

  constructor(private options: ClaudeCodeOptions = {}) {}

  configure(settings: RuntimeSettings) {
    this.options = {
      ...this.options,
      model: settings.model,
      workerAllowedTools: settings.workerAllowedTools ?? this.options.workerAllowedTools,
      mcpServers: settings.mcpServers ?? this.options.mcpServers,
      env: settings.env ?? this.options.env,
    };
  }

  async *runTurn(request: TurnRequest): AsyncIterable<AgentEvent> {
    const configDir = mkdtempSync(join(tmpdir(), "cubicle-"));
    const configPath = join(configDir, "mcp.json");
    writeFileSync(configPath, mcpConfig(request, this.options.mcpServers), { mode: 0o600 });

    const child = spawn(this.options.command ?? "claude", claudeArgs(request, configPath, this.options), {
      cwd: request.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...this.options.env, CLAUDE_CODE_ENTRYPOINT: "cubicle" },
    });

    const onAbort = () => child.kill("SIGTERM");
    request.signal.addEventListener("abort", onAbort, { once: true });

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    const exited = new Promise<number | null>((resolve) => {
      child.on("close", (code) => resolve(code));
      child.on("error", (error) => {
        stderr += error.message;
        resolve(-1);
      });
    });

    // The prompt goes in on stdin as the first stream-json message; stdin stays
    // open so more messages can arrive mid-turn (see deliver()).
    const turn: LiveTurn = { write: (line) => child.stdin.write(line), unseen: [], closed: false };
    const close = () => {
      if (turn.closed) return;
      turn.closed = true;
      child.stdin.end();
    };
    child.stdin.on("error", () => (turn.closed = true)); // the process already exited
    this.live.set(request.agent.id, turn);
    turn.write(inputLine(request.prompt));

    const parser = new StreamParser(request.cwd);
    let finished = false;
    let echoes = 0;
    // A turn's result while delivered messages are still unseen isn't the end:
    // Claude Code goes on to handle them. Only the last result ends the turn.
    let held: Extract<AgentEvent, { type: "done" }> | null = null;
    try {
      for await (const raw of createInterface({ input: child.stdout })) {
        for (const event of parser.feed(raw)) {
          if (event.type === "input_echo") {
            if (echoes++ === 0) continue; // the turn's own prompt
            const id = turn.unseen.shift();
            if (id) yield { type: "seen", messageId: id };
            continue;
          }
          if (event.type === "done") {
            held = event;
            if (turn.unseen.length > 0) continue; // more to come
            close();
            finished = true;
            held = null;
          }
          yield event;
        }
      }
      if (held) {
        finished = true;
        yield held;
      }
      const code = await exited;
      if (!finished) {
        if (request.signal.aborted) {
          yield { type: "error", message: "Stopped" };
        } else {
          const hint = /ENOENT/.test(stderr) ? "Claude Code isn't installed or isn't on PATH." : lastLine(stderr) || `claude exited with code ${code}`;
          yield { type: "error", message: hint };
        }
        yield { type: "done", costUsd: 0, summary: null };
      }
    } finally {
      close();
      if (this.live.get(request.agent.id) === turn) this.live.delete(request.agent.id);
      request.signal.removeEventListener("abort", onAbort);
      if (child.exitCode === null) child.kill("SIGTERM");
      rmSync(configDir, { recursive: true, force: true });
    }
  }
}

function lastLine(text: string): string {
  return text.trim().split("\n").filter(Boolean).pop()?.slice(0, 300) ?? "";
}
