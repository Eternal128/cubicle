// The Agent SDK runtime: runs each turn through Anthropic's Claude Agent SDK
// instead of the `claude` CLI. The agent is the same Claude Code harness, with
// the same tool rules, sandbox, MCP servers and skills as the CLI runtime
// (shared through turnRules() and friends), so the safety rules don't change.
// What changes is billing: SDK traffic is paid from an Anthropic API key, so a
// team can run on API credits. See docs/decisions/025-agent-sdk-runtime.md.
//
// A turn runs inside Cubicle's own process, so it stops when Cubicle closes
// (no detach or reattach), and messages sent mid-turn wait for the next turn.
//
// The SDK brings a 400 MB Claude Code of its own, so it's an optional peer
// dependency, imported only when a turn needs it: everyone else installs without it.
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { z } from "zod";
import { skillsFor } from "../../shared/agent-skills.js";
import type { McpServer, SandboxSettings } from "../../shared/schemas.js";
import { agentEnv } from "./agent-env.js";
import { agentSettingsObject, mcpConfig, turnRules } from "./claude-code.js";
import { DEFAULT_PACKS_DIR, packRules, SKILLS_SOURCE, skillPack } from "./skill-pack.js";
import { StreamParser } from "./stream-parser.js";
import type { AgentEvent, AgentRuntime, RuntimeSettings, TurnRequest } from "./types.js";

const MAX_TURN_MS = 60 * 60_000;

/** The SDK version Cubicle is tested with: the same as in package.json (a unit test checks). */
export const SDK_VERSION = "0.3.335";
const SDK_PACKAGE = "@anthropic-ai/claude-agent-sdk";
export const SDK_INSTALL = `npm install -g ${SDK_PACKAGE}@${SDK_VERSION}`;

/** The installed SDK's version, or null when it isn't there. */
export function installedSdkVersion(): string | null {
  try {
    // Its package.json isn't exported, so find it next to the entry file.
    const entry = createRequire(import.meta.url).resolve(SDK_PACKAGE);
    return z.object({ version: z.string() }).parse(JSON.parse(readFileSync(join(dirname(entry), "package.json"), "utf8"))).version;
  } catch {
    return null;
  }
}

/** The SDK's query(), or a plain sentence saying how to install it. */
export async function loadQuery(load: () => Promise<{ query: unknown }> = () => import("@anthropic-ai/claude-agent-sdk")): Promise<QueryFn> {
  try {
    return (await load()).query as QueryFn;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ERR_MODULE_NOT_FOUND") throw error;
    throw new Error(`The Claude Agent SDK isn't installed. Run \`${SDK_INSTALL}\`, then start Cubicle again.`);
  }
}

/**
 * Variables a parent Claude Code session sets for its own children: its gateway,
 * its sign-in and its session. When Cubicle itself runs inside Claude Code (or
 * the desktop app), passing these on would send the agents through the parent's
 * account, so its plan pays instead of the API key. This runtime promises the
 * key pays, so it drops them. A gateway you set yourself in Settings → Environment
 * still applies.
 */
const PARENT_SESSION = /^(CLAUDECODE|CLAUDE_CODE_(ENTRYPOINT|SESSION_ID|CHILD_SESSION|SESSION_ATTENDED|HOST_.*|SDK_HAS_HOST_AUTH_REFRESH|MESSAGING_.*|ORGANIZATION_UUID|ACCOUNT_UUID|USER_EMAIL|OAUTH_TOKEN|EXECPATH)|CLAUDE_PID)$/;

/**
 * The agent's environment: the shell's (already cleaned by agentEnv) without a
 * parent Claude Code session's own variables, then Settings → Environment on top,
 * as the CLI runner does.
 */
export function sdkEnv(env: Record<string, string | undefined>, configured: Record<string, string> = {}): Record<string, string> {
  const insideClaudeCode = Boolean(env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT);
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (typeof value !== "string") continue;
    if (PARENT_SESSION.test(name)) continue;
    if (insideClaudeCode && (name === "ANTHROPIC_BASE_URL" || name === "ANTHROPIC_AUTH_TOKEN") && !(name in configured)) continue;
    out[name] = value;
  }
  return { ...out, ...configured };
}

/** The SDK's query(), or a fake in tests. */
export type QueryFn = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

export interface AgentSdkOptions {
  model?: string;
  workerAllowedTools?: string[];
  /** The project's own commands, read each turn: see ClaudeCodeOptions. */
  projectCommands?: () => readonly (string | null | undefined)[];
  mcpServers?: Record<string, McpServer>;
  env?: Record<string, string>;
  sandbox?: SandboxSettings;
  /** Files in the repo the sandbox keeps commands from reading (repoPrivatePaths). */
  privatePaths?: string[];
  passEnv?: string[];
  /** The shell environment agents start from (tests pass their own). */
  shellEnv?: Record<string, string | undefined>;
  skillsSource?: string;
  skillPacksDir?: string;
  /** Tests pass a fake; Cubicle uses the SDK's query(). */
  query?: QueryFn;
}

/**
 * The SDK options for one turn: the same rules claudeArgs() gives the CLI.
 * Pure, so the mapping is easy to test.
 */
export function sdkOptions(
  request: Omit<TurnRequest, "signal" | "prompt">,
  options: AgentSdkOptions,
  env: Record<string, string>,
  pluginDir: string | null,
  abortController: AbortController,
): Options {
  const rules = turnRules(request, options);
  const pack = packRules(pluginDir);
  const { mcpServers } = JSON.parse(mcpConfig(request, options.mcpServers)) as { mcpServers: NonNullable<Options["mcpServers"]> };
  return {
    cwd: request.cwd,
    env,
    abortController,
    systemPrompt: { type: "preset", preset: "claude_code", append: request.brief, excludeDynamicSections: true },
    mcpServers,
    strictMcpConfig: true,
    // As with the CLI: every settings file, except for agents working in someone else's branch.
    settingSources: rules.userSettingsOnly ? ["user"] : ["user", "project", "local"],
    permissionMode: rules.readOnly ? "default" : "acceptEdits",
    allowedTools: [...rules.allowed, ...pack.allow],
    disallowedTools: [...rules.denied, ...pack.deny],
    maxBudgetUsd: request.budgetUsd,
    settings: agentSettingsObject(options.sandbox, options.privatePaths) as Options["settings"],
    ...(rules.model ? { model: rules.model } : {}),
    ...(request.spend?.effort ? { effort: request.spend.effort } : {}),
    ...(request.agent.sessionId ? { resume: request.agent.sessionId } : {}),
    // A working folder too, as with the CLI, so a skill's own files can be read.
    ...(pluginDir ? { plugins: [{ type: "local" as const, path: pluginDir }], additionalDirectories: [pluginDir] } : {}),
  };
}

export class AgentSdkRuntime implements AgentRuntime {
  readonly name = "agent-sdk";

  constructor(private options: AgentSdkOptions = {}) {}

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

  private packFor(agent: TurnRequest["agent"]): string | null {
    try {
      return skillPack(skillsFor(agent), this.options.skillsSource ?? SKILLS_SOURCE, this.options.skillPacksDir ?? DEFAULT_PACKS_DIR);
    } catch {
      return null;
    }
  }

  async *runTurn(request: TurnRequest): AsyncIterable<AgentEvent> {
    const abort = new AbortController();
    const stop = () => abort.abort();
    request.signal.addEventListener("abort", stop, { once: true });
    if (request.signal.aborted) stop();
    let timedOut = false;
    const limit = setTimeout(() => {
      timedOut = true;
      stop();
    }, MAX_TURN_MS);
    limit.unref();

    // Your shell's environment minus what looks secret; ANTHROPIC_API_KEY is Claude Code's own, so it stays.
    const { env } = agentEnv(this.options.shellEnv ?? process.env, this.options.passEnv, this.options.env);
    const clean = sdkEnv(env, this.options.env);
    const pluginDir = request.skills !== false ? this.packFor(request.agent) : null;
    const options = sdkOptions(request, this.options, clean, pluginDir, abort);

    // The SDK yields the same messages the CLI prints as stream-json, so the same parser reads them.
    const parser = new StreamParser(request.cwd);
    let done: Extract<AgentEvent, { type: "done" }> | null = null;
    let failed: Extract<AgentEvent, { type: "error" }> | null = null;
    try {
      const run = this.options.query ?? (await loadQuery());
      for await (const message of run({ prompt: request.prompt, options })) {
        for (const event of parser.feed(JSON.stringify(message))) {
          if (event.type === "done") done = event;
          else if (event.type === "error") failed = event;
          else if (event.type !== "input_echo") yield event;
        }
      }
    } catch (error) {
      failed ??= { type: "error", message: (error instanceof Error && error.message.split("\n")[0]?.slice(0, 300)) || "The Agent SDK stopped." };
    } finally {
      request.signal.removeEventListener("abort", stop);
      clearTimeout(limit);
      stop(); // the reader stopped early (paused, restarted): don't leave the turn running
    }

    if (done && !failed) {
      yield done;
      return;
    }
    const message = request.signal.aborted ? "Stopped" : timedOut ? `Stopped after ${MAX_TURN_MS / 60_000} minutes.` : (failed?.message ?? "The turn ended without a result.");
    // A rate limit goes along, so the agent waits for the reset instead of stopping on an error.
    const rateLimit = !request.signal.aborted && !timedOut && failed?.rateLimit ? { rateLimit: failed.rateLimit } : {};
    yield { type: "error", message, ...rateLimit };
    // No result means no session total: report this turn as $0 rather than a total of $0,
    // which would reset the session's running cost and count earlier turns again next time.
    yield done ? { ...done, summary: null } : { type: "done", costUsd: 0, summary: null };
  }
}
