// The real AgentRuntime: runs one turn of an agent with the Claude Code CLI in
// headless mode, resuming the agent's own session so it remembers earlier
// turns. The agent reaches Cubicle only through the MCP server we pass in, and
// can use only the tools on its role's allow-list.
import { skillsFor } from "../../shared/agent-skills.js";
import { isAuditor } from "../../shared/checkers.js";
import { type McpServer, type SandboxSettings, SECRET_FOLDERS } from "../../shared/schemas.js";
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Role } from "../../shared/types.js";
import { z } from "zod";
import { writeFileAtomic } from "./atomic-write.js";
import { StreamParser } from "./stream-parser.js";
import type { AgentEvent, AgentRuntime, ReattachedRun, RuntimeSettings, TurnRequest } from "./types.js";
import { agentEnv } from "./agent-env.js";
import { DEFAULT_PACKS_DIR, packRules, SKILLS_SOURCE, skillPack } from "./skill-pack.js";

/** Our MCP server's name inside Claude Code. Tools appear as mcp__cubicle__<tool>. */
export const MCP_SERVER_NAME = "cubicle";

// Skill loads one of the agent's skills (its own pack, from --plugin-dir): reading, nothing more.
const READ_ONLY = ["Read", "Glob", "Grep", "TodoWrite", "Skill"];

/** The lead plans. It can read the repo and use Cubicle's tools, nothing else. */
const LEAD_TOOLS = [...READ_ONLY, `mcp__${MCP_SERVER_NAME}`];

/**
 * Workers build. These bare names would reach any file the user can, so the
 * walls come from FILE_TOOL_WALLS in agentSettingsObject(), not from this list
 * or from acceptEdits mode.
 */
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
  "Bash(git restore:*)",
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

/**
 * Claude Code's own config files, which no agent may edit in its desk. A
 * project's .claude/settings.json can add hooks (which run outside the
 * sandbox), widen permissions or take commands out of the sandbox. An agent
 * that could write one would loosen its own limits from its next turn, or
 * those of QA and the checkers who work on its branch. (`Edit` rules cover
 * every file-editing tool; the sandbox already keeps shell commands away
 * from these files.)
 */
export const AGENT_CONFIG_FILES = ["Edit(**/.claude/**)", "Edit(**/.mcp.json)", "Edit(**/CLAUDE.local.md)"];

export { SECRET_FOLDERS };

/**
 * Files no agent's file tools (Read, Grep, Glob) may read, in any role. The
 * sandbox's denyRead only covers shell commands: Claude Code's file tools run
 * outside it. So the secret folders are denied here too, along with the
 * repo's .env files and Cubicle's own folder, which holds every agent's MCP
 * token and the env vars set in Settings (private.ts). The lead works in the
 * repo root, so these rules are what keep it out; a desk sits inside
 * .cubicle/, but its own files are below the agent's working folder, which
 * "./.cubicle/**" (relative to that folder) doesn't reach.
 */
export const SECRET_READS = [
  ...SECRET_FOLDERS.flatMap((path) => [`Read(${path})`, `Read(${path}/**)`]),
  "Read(./.cubicle/**)",
  "Read(**/.env)",
  "Read(**/.env.*)",
];

/**
 * Claude Code permissions that keep every agent's file tools inside its
 * working folder (its desk, or the repo root for the lead), whatever its
 * allow list says. No allow rule lifts them.
 * - blockWritesOutsideWorkingDirectories: Write, Edit and NotebookEdit refuse
 *   any path outside the folder (and Claude Code's settings files inside it).
 * - blockFileToolReadsOutsideWorkingDirectories: Read, Grep and Glob refuse
 *   paths outside it. Claude Code reads this one only from --settings at
 *   launch, which is how Cubicle passes it. Unlike
 *   blockReadsOutsideWorkingDirectories it leaves shell commands alone, so
 *   `npm test` can still read the toolchain; the sandbox limits those.
 */
export const FILE_TOOL_WALLS = {
  blockWritesOutsideWorkingDirectories: true,
  blockFileToolReadsOutsideWorkingDirectories: true,
};

/**
 * Claude Code's settings for one agent. Commits and PRs carry no AI
 * attribution (AGENTS.md). With the sandbox on, every command (and anything
 * it starts, like an npm script) can write only in the agent's folder and
 * reach only the allowed websites. It fails closed: if the sandbox can't
 * start, the agent doesn't run, and it can't retry a command outside it.
 */
export function agentSettings(sandbox?: SandboxSettings, privatePaths: string[] = []): string {
  return JSON.stringify(agentSettingsObject(sandbox, privatePaths));
}

/**
 * Files in this repo no agent's commands may read, as absolute paths: Cubicle's
 * secrets and each run's MCP config (agents' tokens), and the repo's .env files.
 * SECRET_READS keeps file tools out of them; this keeps out shell commands, like
 * an npm script that cats ../../secrets.json from a desk.
 */
export function repoPrivatePaths(root: string, names: string[]): string[] {
  const envFiles = names.filter((n) => n === ".env" || n.startsWith(".env."));
  return [join(root, ".cubicle", "config.json"), join(root, ".cubicle", "secrets.json"), join(root, ".cubicle", "runs"), ...envFiles.map((n) => join(root, n))];
}

/** agentSettings() as an object, for the Agent SDK, which takes settings in-process. */
export function agentSettingsObject(sandbox?: SandboxSettings, privatePaths: string[] = []): Record<string, unknown> {
  return {
    includeCoAuthoredBy: false,
    attribution: { commit: "", pr: "" },
    // On even with the sandbox off: the sandbox only ever limited shell commands.
    permissions: { ...FILE_TOOL_WALLS },
    ...(sandbox?.enabled
      ? {
          sandbox: {
            enabled: true,
            failIfUnavailable: true,
            allowUnsandboxedCommands: false,
            network: { allowedDomains: sandbox.allowedDomains },
            filesystem: { denyRead: [...SECRET_FOLDERS, ...privatePaths] },
          },
        }
      : {}),
  };
}

/** Newer Claude Code flags Cubicle uses when the installed version has them. */
export interface ClaudeFlags {
  /** --effort: how hard the model thinks (the cost profile's per-role effort). */
  effort: boolean;
  /**
   * --exclude-dynamic-system-prompt-sections: moves the folder, git status and
   * other per-machine lines out of Claude Code's system prompt, so every agent
   * reads the same cached copy of it instead of each caching its own.
   */
  excludeDynamic: boolean;
  /** --plugin-dir: loads the agent's skill pack (ADR 024). Without it, agents work from their briefs alone. */
  pluginDir: boolean;
}

/** Which of those flags `claude --help` lists. A version that can't say gets none of them. */
export function detectFlags(command = "claude"): ClaudeFlags {
  try {
    const help = spawnSync(command, ["--help"], { encoding: "utf8", timeout: 15_000 });
    const text = `${help.stdout ?? ""}${help.stderr ?? ""}`;
    return {
      effort: /--effort\b/.test(text),
      excludeDynamic: text.includes("--exclude-dynamic-system-prompt-sections"),
      pluginDir: /--plugin-dir\b/.test(text),
    };
  } catch {
    return { effort: false, excludeDynamic: false, pluginDir: false };
  }
}

export interface ClaudeCodeOptions {
  /** Path to the `claude` binary. */
  command?: string;
  model?: string;
  /** Extra allow rules for workers, from .cubicle/config.json. */
  workerAllowedTools?: string[];
  /** The project's own commands (the configured test command, the detected test, lint, type-check and build), read each turn. */
  projectCommands?: () => readonly (string | null | undefined)[];
  /** Extra MCP servers from the config, each for the lead, the workers or both. */
  mcpServers?: Record<string, McpServer>;
  /** Extra environment variables for the claude process. */
  env?: Record<string, string>;
  /** Where commands may write and which sites they may reach. Off when left out. */
  sandbox?: SandboxSettings;
  /** Files in the repo the sandbox keeps commands from reading (repoPrivatePaths). */
  privatePaths?: string[];
  /** Shell variables agents get even though they look secret. */
  passEnv?: string[];
  /** The shell environment agents start from (tests pass their own). */
  shellEnv?: Record<string, string | undefined>;
  /** Where Cubicle's skills are, and where each role's pack is built (tests pass their own). */
  skillsSource?: string;
  skillPacksDir?: string;
  /** The newer flags the installed Claude Code has. Left out: none (detected once when the runtime starts its first turn). */
  flags?: ClaudeFlags;
  /** Whether a live pid is this run's runner. Tests pass their own; Cubicle uses isRunner. */
  isRunner?: (pid: number, dir: string) => boolean;
}

/** The extra servers this role gets. */
export function serversFor(role: Role, servers: Record<string, McpServer> = {}): [string, McpServer][] {
  // QA gets the workers' servers; the reviewer and auditors only read, so they get the lead's.
  const as = role === "lead" || isAuditor(role) ? "lead" : "worker";
  return Object.entries(servers).filter(([, s]) => s.for.includes(as));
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
/** What one agent may do in a turn: its tools, its permission mode, whose settings apply and its model. */
export interface TurnRules {
  readOnly: boolean;
  allowed: string[];
  denied: string[];
  userSettingsOnly: boolean;
  model: string | undefined;
}

// A plain command: words of letters, digits and @%+=:,./- with single spaces. "a && b" or "a; b" stays out, since an
// allow rule for it would cover more than the project names.
const PLAIN_COMMAND = /^[\w@%+=:,./-]+(?: [\w@%+=:,./-]+)*$/;

/**
 * Allow rules for the project's own commands, so a builder can run the tests Cubicle detected or was told to use
 * (`make test`, `bundle exec rspec`, `python3 -m unittest`), not only the npm and pytest ones in WORKER_TOOLS.
 */
export function projectCommandRules(commands: readonly (string | null | undefined)[]): string[] {
  const plain = commands.map((c) => c?.trim() ?? "").filter((c) => c !== "" && PLAIN_COMMAND.test(c));
  return [...new Set(plain)].map((c) => `Bash(${c}:*)`);
}

/** The rules for one turn, shared by the CLI (claudeArgs) and the Agent SDK runtime. */
export function turnRules(
  request: Pick<TurnRequest, "agent" | "spend">,
  options: Pick<ClaudeCodeOptions, "mcpServers" | "workerAllowedTools" | "projectCommands" | "model"> = {},
): TurnRules {
  const role: Role = request.agent.role;
  const extraServers = serversFor(role, options.mcpServers).map(([name]) => `mcp__${name}`);
  // QA gets the builders' tools: it writes and runs tests. Cubicle refuses its handoff if it touched anything but test files.
  // The lead, the reviewer and the auditors read: no edits, no shell (and no extra worker tool rules).
  const readOnly = role === "lead" || isAuditor(role);
  const project = readOnly ? [] : projectCommandRules(options.projectCommands?.() ?? []).filter((rule) => !WORKER_TOOLS.includes(rule));
  const allowed = readOnly ? [...LEAD_TOOLS, ...extraServers] : [...WORKER_TOOLS, ...project, ...(options.workerAllowedTools ?? []), ...extraServers];
  const denied = readOnly
    ? [...ALWAYS_DENIED, ...SECRET_READS, "Edit", "MultiEdit", "Write", "NotebookEdit", "Bash"]
    : [...ALWAYS_DENIED, ...SECRET_READS, ...AGENT_CONFIG_FILES];
  // QA, the reviewer and the auditors work in a builder's branch: its .claude/settings.json (hooks, permissions, sandbox
  // exceptions) mustn't apply to them. Builders work on the human's own branch point, so the repo's settings still apply.
  const userSettingsOnly = role === "qa" || isAuditor(role);
  // The cost profile decides when it's given (an agent's or the team's model still wins inside it).
  const model = request.spend ? request.spend.model : request.agent.model || options.model;
  return { readOnly, allowed, denied, userSettingsOnly, model: model || undefined };
}

export function claudeArgs(
  request: Omit<TurnRequest, "signal" | "prompt" | "mcpToken">,
  mcpConfigPath: string,
  options: ClaudeCodeOptions = {},
  /** This agent's skill pack, from skillPack(). */
  pluginDir: string | null = null,
): string[] {
  const { readOnly, allowed, denied, userSettingsOnly, model } = turnRules(request, options);
  const pack = packRules(pluginDir);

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
    // A Read rule alone isn't enough: outside the working folders Claude Code refuses a read before it checks the rules.
    // So the pack is a working folder too, and packRules still denies every edit to it.
    ...(pluginDir ? ["--plugin-dir", pluginDir, "--add-dir", pluginDir] : []),
    ...(userSettingsOnly ? ["--setting-sources", "user"] : []),
    "--permission-mode",
    readOnly ? "default" : "acceptEdits",
    "--allowedTools",
    ...allowed,
    ...pack.allow,
    "--disallowedTools",
    ...denied,
    ...pack.deny,
    "--max-budget-usd",
    request.budgetUsd.toFixed(2),
    "--settings",
    agentSettings(options.sandbox, options.privatePaths),
    ...(model ? ["--model", model] : []),
    ...(request.spend?.effort && options.flags?.effort ? ["--effort", request.spend.effort] : []),
    ...(options.flags?.excludeDynamic ? ["--exclude-dynamic-system-prompt-sections"] : []),
    ...(request.agent.sessionId ? ["--resume", request.agent.sessionId] : []),
  ];
}

/** One stream-json input line: a user message. */
export function inputLine(text: string): string {
  return `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text }] } })}\n`;
}

/** A turn Cubicle is following: messages for it go into its run folder. */
interface LiveRun {
  dir: string;
  /** Ids of messages sent into the turn after its prompt, in order: the n-th echo after the prompt is the n-th id. */
  delivered: string[];
}


const POLL_MS = 100;
const MAX_TURN_MS = 60 * 60_000;
const KEEP_RUNS_MS = 24 * 60 * 60_000;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The runner script: built JavaScript next to this file, or the TypeScript source in development and tests. */
function runnerCommand(): string[] {
  const js = fileURLToPath(new URL("./runner.js", import.meta.url));
  if (existsSync(js)) return [js];
  return ["--experimental-strip-types", "--no-warnings", fileURLToPath(new URL("./runner.ts", import.meta.url))];
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the live process `pid` is the runner of the run in `dir`, told by the
 * run folder on its command line. After a crash or a reboot, the pid a run left
 * behind can belong to any other program: following it would never end, and
 * stopping it would kill that program. Where a command line can't be read
 * (Windows), the pid is all there is.
 */
export function isRunner(pid: number, dir: string): boolean {
  let command: string;
  try {
    command = readFileSync(`/proc/${pid}/cmdline`, "utf8"); // Linux, where ps may not be installed
  } catch {
    const ps = spawnSync("ps", ["-ww", "-o", "args=", "-p", String(pid)], { encoding: "utf8", timeout: 5_000 });
    if (ps.error || ps.stderr) return true; // no ps, or it may not look
    command = ps.stdout;
  }
  // Just the folder's name, which is unique: ps can escape letters in the rest of the path.
  return command.includes(basename(dir));
}

const runSpec = z.object({ agentId: z.string(), cwd: z.string() });

/** A run's spec.json, or null if it's missing or unreadable (Cubicle died while writing it, say). */
function readSpec(dir: string): z.infer<typeof runSpec> | null {
  try {
    return runSpec.parse(JSON.parse(readFileSync(join(dir, "spec.json"), "utf8")));
  } catch {
    return null;
  }
}

/**
 * Each turn runs in a detached runner process (runner.ts) that owns Claude
 * Code, writing its output to the run's folder. Cubicle follows that file. So
 * when Cubicle closes, the turn keeps going, and when it starts again it picks
 * the turn back up (reattach) from where it stopped reading.
 */
export class ClaudeCodeRuntime implements AgentRuntime {
  readonly name = "claude-code";
  private live = new Map<string, LiveRun>();
  private readonly runsDir: string;
  /** Cubicle is closing and leaving the turns running: stop reading them. */
  private detached = false;

  constructor(private options: ClaudeCodeOptions & { runsDir?: string } = {}) {
    this.runsDir = options.runsDir ?? join(tmpdir(), "cubicle-runs");
    mkdirSync(this.runsDir, { recursive: true, mode: 0o700 });
    this.prune();
  }

  configure(settings: RuntimeSettings) {
    this.options = {
      ...this.options,
      model: settings.model,
      workerAllowedTools: settings.workerAllowedTools ?? this.options.workerAllowedTools,
      mcpServers: settings.mcpServers ?? this.options.mcpServers,
      env: settings.env ?? this.options.env,
      sandbox: settings.sandbox ?? this.options.sandbox,
    };
  }

  detach() {
    this.detached = true;
  }

  /** The agent's skills, as a plugin folder; null if they can't be found (the agent then works from its brief alone). */
  private packFor(agent: TurnRequest["agent"]): string | null {
    try {
      return skillPack(skillsFor(agent), this.options.skillsSource ?? SKILLS_SOURCE, this.options.skillPacksDir ?? DEFAULT_PACKS_DIR);
    } catch {
      return null;
    }
  }

  deliver(agentId: string, messageId: string, text: string): boolean {
    const run = this.live.get(agentId);
    if (!run || existsSync(join(run.dir, "closed"))) return false;
    run.delivered.push(messageId);
    appendFileSync(join(run.dir, "in.jsonl"), `${JSON.stringify({ id: messageId, text })}\n`);
    return true;
  }

  async *runTurn(request: TurnRequest): AsyncIterable<AgentEvent> {
    this.options.flags ??= detectFlags(this.options.command ?? "claude");
    const dir = join(this.runsDir, `${Date.now()}-${request.agent.id}-${globalThis.crypto.randomUUID().slice(0, 6)}`);
    mkdirSync(dir, { mode: 0o700 });
    // The MCP secret and any configured variables live in private files, never on a command line.
    const configPath = join(dir, "mcp.json");
    writeFileSync(configPath, mcpConfig(request, this.options.mcpServers), { mode: 0o600 });
    const spec = {
      agentId: request.agent.id,
      command: this.options.command ?? "claude",
      args: claudeArgs(request, configPath, this.options, request.skills !== false && this.options.flags.pluginDir ? this.packFor(request.agent) : null),
      cwd: request.cwd,
      env: this.options.env ?? {},
      prompt: request.prompt,
      maxMs: MAX_TURN_MS,
    };
    writeFileAtomic(join(dir, "spec.json"), JSON.stringify(spec), 0o600);
    // Its own session: Ctrl+C in Cubicle's terminal, or closing it, doesn't reach the turn.
    // The runner passes its own environment on to Claude Code: your shell's, minus what looks secret.
    const { env } = agentEnv(this.options.shellEnv ?? process.env, this.options.passEnv, this.options.env);
    const runner = spawn(process.execPath, [...runnerCommand(), dir], { detached: true, stdio: "ignore", cwd: request.cwd, env });
    runner.unref();
    yield* this.follow(request.agent.id, dir, request.cwd, request.signal, 0);
  }

  /** Turns that kept running (or finished) while Cubicle was closed, and haven't been read to the end. */
  reattach(): ReattachedRun[] {
    const runs: ReattachedRun[] = [];
    for (const name of readdirSync(this.runsDir).sort()) {
      const dir = join(this.runsDir, name);
      if (existsSync(join(dir, "consumed"))) continue;
      const spec = readSpec(dir);
      if (!spec) continue; // its runner can't have started either: one broken run mustn't keep Cubicle from opening
      const cursor = existsSync(join(dir, "cursor")) ? Number(readFileSync(join(dir, "cursor"), "utf8")) || 0 : 0;
      runs.push({ agentId: spec.agentId, follow: (signal) => this.follow(spec.agentId, dir, spec.cwd, signal, cursor) });
    }
    return runs;
  }

  /**
   * Reads the run's output as it grows and turns it into events, until the
   * runner has finished and everything is read. Lines before `resumeAt` (bytes)
   * were already handled before a restart: they're parsed again, to rebuild
   * the parser's state, but not repeated.
   */
  private async *follow(agentId: string, dir: string, cwd: string, signal: AbortSignal, resumeAt: number): AsyncGenerator<AgentEvent> {
    const run: LiveRun = { dir, delivered: [] };
    const inbox = join(dir, "in.jsonl");
    if (existsSync(inbox)) {
      for (const line of readFileSync(inbox, "utf8").split("\n")) if (line.trim()) run.delivered.push((JSON.parse(line) as { id: string }).id);
    }
    this.live.set(agentId, run);
    // Stopped on purpose: it's over now, even before the runner has finished
    // exiting, so a quick restart never picks it back up.
    const onAbort = () => {
      writeFileSync(join(dir, "consumed"), "");
      // Before looking for the pid: a runner that isn't up yet has none to signal, and finds this file instead.
      writeFileSync(join(dir, "stop"), "");
      this.stopRun(dir);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();

    const parser = new StreamParser(cwd);
    const out = join(dir, "out.jsonl");
    let offset = 0;
    let echoes = 0;
    let last: Extract<AgentEvent, { type: "done" }> | null = null;
    let failed: Extract<AgentEvent, { type: "error" }> | null = null;
    const started = Date.now();
    let known = false; // the pid has been checked to be this run's runner
    try {
      for (;;) {
        const exited = readExit(dir) !== null; // a half-written file counts as not yet
        const size = existsSync(out) ? statSync(out).size : 0;
        if (size > offset) {
          const fd = openSync(out, "r");
          const buf = Buffer.alloc(size - offset);
          readSync(fd, buf, 0, buf.length, offset);
          closeSync(fd);
          const text = buf.toString("utf8");
          const end = text.lastIndexOf("\n");
          if (end !== -1) {
            for (const line of text.slice(0, end).split("\n")) {
              const lineStart = offset;
              offset += Buffer.byteLength(line) + 1;
              const replay = lineStart < resumeAt;
              for (const event of parser.feed(line)) {
                if (event.type === "input_echo") {
                  const id = echoes++ === 0 ? undefined : run.delivered[echoes - 2];
                  if (id && !replay) yield { type: "seen", messageId: id };
                } else if (event.type === "done") {
                  last = event; // only the last result ends the turn
                } else if (event.type === "error") {
                  failed = event;
                } else if (!replay) {
                  yield event;
                }
              }
              if (!replay) writeFileSync(join(dir, "cursor"), String(offset));
            }
            continue; // read again before deciding the turn is over
          }
        }
        if (exited) break;
        if (this.detached) return; // the turn carries on; the next start reads the rest
        // A runner killed outright never writes exit.json.
        const pid = readPid(dir);
        if (pid && !isAlive(pid)) break;
        if (pid && !known) {
          if (!this.isRunner(pid, dir)) {
            if (readExit(dir)) continue; // it finished between the two looks: read the rest
            break;
          }
          known = true;
        }
        if (!pid && Date.now() - started > 15_000) {
          failed = { type: "error", message: "The turn's runner didn't start." };
          break;
        }
        await wait(POLL_MS);
      }

      const exit = readExit(dir) ?? { code: null, undelivered: [] };
      for (const id of exit.undelivered) yield { type: "undelivered", messageId: id };
      if (last && !failed) {
        yield last;
      } else {
        const stderr = existsSync(join(dir, "err.log")) ? readFileSync(join(dir, "err.log"), "utf8") : "";
        const message = signal.aborted
          ? "Stopped"
          : (failed?.message ?? (/ENOENT/.test(stderr) ? "Claude Code isn't installed or isn't on PATH." : lastLine(stderr) || `claude exited with code ${exit.code}`));
        yield { type: "error", message, ...(!signal.aborted && failed?.rateLimit ? { rateLimit: failed.rateLimit } : {}) };
        // A result's cost is the session's running total, so it must say so: added as this
        // turn's cost, every earlier turn would count again on each failed (or rate-limited) turn.
        yield last ? { ...last, summary: null } : { type: "done", costUsd: 0, summary: null };
      }
      writeFileSync(join(dir, "consumed"), "");
      rmSync(join(dir, "mcp.json"), { force: true }); // the secret isn't needed once the turn is over
      rmSync(join(dir, "spec.json"), { force: true }); // nor the configured variables
    } finally {
      // If Cubicle is closing (the reader stops without aborting), the runner keeps going.
      signal.removeEventListener("abort", onAbort);
      if (this.live.get(agentId) === run) this.live.delete(agentId);
    }
  }

  private isRunner(pid: number, dir: string): boolean {
    return (this.options.isRunner ?? isRunner)(pid, dir);
  }

  /** Stops a turn: the runner and Claude Code share a process group. */
  private stopRun(dir: string) {
    const pid = readPid(dir);
    // Someone else's process now. (A dead runner's group can still hold Claude Code, so that one is signalled.)
    if (!pid || (isAlive(pid) && !this.isRunner(pid, dir))) return;
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // Already gone.
      }
    }
  }

  /** Deletes finished runs older than a day. */
  private prune() {
    for (const name of readdirSync(this.runsDir)) {
      const dir = join(this.runsDir, name);
      try {
        if (existsSync(join(dir, "consumed")) && Date.now() - statSync(dir).mtimeMs > KEEP_RUNS_MS) rmSync(dir, { recursive: true, force: true });
      } catch {
        // In use or unreadable: leave it.
      }
    }
  }
}

const exitFileSchema = z.object({ code: z.number().nullable(), undelivered: z.array(z.string()) });

/** The runner's exit.json, or null if it isn't there yet or doesn't parse and validate: the next poll tries again. */
export function readExit(dir: string): { code: number | null; undelivered: string[] } | null {
  try {
    const parsed = exitFileSchema.safeParse(JSON.parse(readFileSync(join(dir, "exit.json"), "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null; // missing, or not valid JSON yet
  }
}

/** The runner's pid, or 0 (no pid) if runner.pid is missing, empty or not a positive whole number. */
export function readPid(dir: string): number {
  try {
    const text = readFileSync(join(dir, "runner.pid"), "utf8").trim();
    return /^\d+$/.test(text) ? Number(text) : 0;
  } catch {
    return 0;
  }
}

function lastLine(text: string): string {
  return text.trim().split("\n").filter(Boolean).pop()?.slice(0, 300) ?? "";
}
