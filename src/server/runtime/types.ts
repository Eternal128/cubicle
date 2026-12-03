// The AgentRuntime port: how the core runs one turn of an agent without
// knowing whether it's Claude Code, a scripted demo, or something else.
import type { TurnSpend } from "../../shared/cost-profiles.js";
import type { Agent, TokenUsage } from "../../shared/types.js";

/** What happened during a turn, in order. The orchestrator turns these into desk status and log lines. */
export type AgentEvent =
  /** The runtime knows the session id (resume it next turn). */
  | { type: "session"; sessionId: string }
  /** The runtime compacted the agent's context: details of its task may be gone. */
  | { type: "compaction" }
  /** The model is generating text or thinking. */
  | { type: "thinking" }
  /** Text the agent wrote. */
  | { type: "text"; text: string }
  /** The agent called a tool. `summary` is human: "Editing src/app.ts". */
  | { type: "tool"; name: string; summary: string }
  /** Tokens in the context window as of the main agent's latest request. `used` is null when the usage reported is incomplete. */
  | { type: "context"; used: number | null; model: string | null }
  /** The size of that model's context window, as the runtime reports it. */
  | { type: "context_window"; model: string; window: number }
  /** A tool call failed or was refused. */
  | { type: "tool_error"; name: string; message: string }
  /**
   * The turn ended. `costUsd` is this turn's cost, unless `sessionTotal` is
   * set: then it's the whole session's running total so far (Claude Code
   * reports it that way when a session is resumed), and the core works out
   * this turn's share from the last total it saw for that session.
   * `costUsd` is null when the runtime doesn't report a price (Codex reports
   * tokens only): the cost is unknown, not zero. `tokens`, when given, is
   * counted the same way as the cost (a session total if `sessionTotal`).
   */
  | { type: "done"; costUsd: number | null; sessionTotal?: true; tokens?: TokenUsage; summary: string | null }
  /** The turn failed. `rateLimit` is set when a rate limit ended it. */
  | { type: "error"; message: string; rateLimit?: RateLimit }
  /** The agent picked up a message delivered during this turn (see AgentRuntime.deliver). */
  | { type: "seen"; messageId: string }
  /** Claude Code echoed back an input message: the parser's raw signal, turned into "seen" by the runtime. */
  | { type: "input_echo" }
  /** A message delivered as the turn was ending, too late for it: it should start the next turn instead. */
  | { type: "undelivered"; messageId: string };

/** What the runtime knows about the limit that ended a turn. `resetsAt` is as reported: Unix seconds or milliseconds. */
export interface RateLimit {
  resetsAt?: number;
}

export interface TurnRequest {
  agent: Agent;
  /** The turn prompt (this turn's inbox). */
  prompt: string;
  /** The role brief, sent as the system prompt. */
  brief: string;
  /** Where the agent works: the repo for the lead, a worktree for a worker. */
  cwd: string;
  /** URL of this agent's MCP endpoint. */
  mcpUrl: string;
  /** Secret for this agent's MCP endpoint, sent as a Bearer token. New every run. */
  mcpToken: string;
  /** Spend cap for this turn, in USD. */
  budgetUsd: number;
  /** The model and effort for this turn, from the cost profile. Left out: the agent's or team's model, Claude Code's default effort. */
  spend?: TurnSpend;
  /** Whether the agent gets its skills this turn (ADR 024). Left out: it does. */
  skills?: boolean;
  signal: AbortSignal;
}

import type { McpServer, SandboxSettings } from "../../shared/schemas.js";

export interface AgentRuntime {
  readonly name: string;
  runTurn(request: TurnRequest): AsyncIterable<AgentEvent>;
  /**
   * Hands a message to an agent in the middle of a turn, so it sees it after
   * its current step instead of next turn. Returns false when that isn't
   * possible (no turn running, or the turn is wrapping up): the caller then
   * queues it. When the agent picks it up, the turn yields { type: "seen" }.
   */
  deliver?(agentId: string, messageId: string, text: string): boolean;
  /** New settings for later turns (the team's default model, workers' extra commands). */
  configure?(settings: RuntimeSettings): void;
  /** Cubicle is closing and leaving turns running: stop following them (without stopping them). */
  detach?(): void;
  /** Turns that kept running while Cubicle was closed (or finished while it was), to follow again. */
  reattach?(): ReattachedRun[];
}

/** A turn that kept running while Cubicle was closed, ready to be followed again. */
export interface ReattachedRun {
  agentId: string;
  /** Follows the rest of the turn. Aborting the signal stops it. */
  follow(signal: AbortSignal): AsyncIterable<AgentEvent>;
}

/** Settings a runtime applies to later turns. */
export interface RuntimeSettings {
  model?: string;
  workerAllowedTools?: string[];
  /** Extra MCP servers, by name, each for the lead, the workers or both. */
  mcpServers?: Record<string, McpServer>;
  /** Extra environment variables for the agent's process. */
  env?: Record<string, string>;
  /** Where agents' commands may write and which websites they may reach. */
  sandbox?: SandboxSettings;
}
