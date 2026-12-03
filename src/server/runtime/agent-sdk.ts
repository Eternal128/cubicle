// The Agent SDK runtime: runs each turn through Anthropic's Claude Agent SDK
// instead of the `claude` CLI. The agent is the same Claude Code harness, with
// the same tool rules, sandbox, MCP servers and skills as the CLI runtime
// (shared through turnRules() and friends), so the safety rules don't change.
// What changes is billing: SDK traffic is paid from an Anthropic API key, so a
// team can run on API credits. See docs/decisions/025-agent-sdk-runtime.md.
//
// A turn runs inside Cubicle's own process, so it stops when Cubicle closes
// (no detach or reattach), and messages sent mid-turn wait for the next turn.
import { query as sdkQuery, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { skillsFor } from "../../shared/agent-skills.js";
import type { McpServer, SandboxSettings } from "../../shared/schemas.js";
import { agentEnv } from "./agent-env.js";
import { agentSettingsObject, mcpConfig, turnRules } from "./claude-code.js";
import { DEFAULT_PACKS_DIR, SKILLS_SOURCE, skillPack } from "./skill-pack.js";
import { StreamParser } from "./stream-parser.js";
import type { AgentEvent, AgentRuntime, RuntimeSettings, TurnRequest } from "./types.js";

const MAX_TURN_MS = 60 * 60_000;

/** The SDK's query(), or a fake in tests. */
export type QueryFn = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

export interface AgentSdkOptions {
  model?: string;
  workerAllowedTools?: string[];
  mcpServers?: Record<string, McpServer>;
  env?: Record<string, string>;
  sandbox?: SandboxSettings;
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
    allowedTools: rules.allowed,
    disallowedTools: rules.denied,
    maxBudgetUsd: request.budgetUsd,
    settings: agentSettingsObject(options.sandbox) as Options["settings"],
    ...(rules.model ? { model: rules.model } : {}),
    ...(request.spend?.effort ? { effort: request.spend.effort } : {}),
    ...(request.agent.sessionId ? { resume: request.agent.sessionId } : {}),
    ...(pluginDir ? { plugins: [{ type: "local" as const, path: pluginDir }] } : {}),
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
    const clean = Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => typeof e[1] === "string"));
    const pluginDir = request.skills !== false ? this.packFor(request.agent) : null;
    const options = sdkOptions(request, this.options, clean, pluginDir, abort);
    const run = this.options.query ?? (sdkQuery as QueryFn);

    // The SDK yields the same messages the CLI prints as stream-json, so the same parser reads them.
    const parser = new StreamParser(request.cwd);
    let done: Extract<AgentEvent, { type: "done" }> | null = null;
    let failed: string | null = null;
    try {
      for await (const message of run({ prompt: request.prompt, options })) {
        for (const event of parser.feed(JSON.stringify(message))) {
          if (event.type === "done") done = event;
          else if (event.type === "error") failed = event.message;
          else if (event.type !== "input_echo") yield event;
        }
      }
    } catch (error) {
      failed ??= error instanceof Error ? error.message.split("\n")[0]?.slice(0, 300) || "The Agent SDK stopped." : "The Agent SDK stopped.";
    } finally {
      request.signal.removeEventListener("abort", stop);
      clearTimeout(limit);
      stop(); // the reader stopped early (paused, restarted): don't leave the turn running
    }

    if (done && !failed) {
      yield done;
      return;
    }
    const message = request.signal.aborted ? "Stopped" : timedOut ? `Stopped after ${MAX_TURN_MS / 60_000} minutes.` : (failed ?? "The turn ended without a result.");
    yield { type: "error", message };
    yield { type: "done", costUsd: done?.costUsd ?? 0, sessionTotal: true, summary: null };
  }
}
