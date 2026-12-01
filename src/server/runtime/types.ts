// The AgentRuntime port: how the core runs one turn of an agent without
// knowing whether it's Claude Code, a scripted demo, or something else.
import type { Agent } from "../../shared/types.js";

/** What happened during a turn, in order. The orchestrator turns these into desk status and log lines. */
export type AgentEvent =
  /** The runtime knows the session id (resume it next turn). */
  | { type: "session"; sessionId: string }
  /** The model is generating text or thinking. */
  | { type: "thinking" }
  /** Text the agent wrote. */
  | { type: "text"; text: string }
  /** The agent called a tool. `summary` is human: "Editing src/app.ts". */
  | { type: "tool"; name: string; summary: string }
  /** A tool call failed or was refused. */
  | { type: "tool_error"; name: string; message: string }
  /** The turn finished. */
  | { type: "done"; costUsd: number; summary: string | null }
  /** The turn failed. */
  | { type: "error"; message: string };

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
  signal: AbortSignal;
}

import type { McpServer } from "../../shared/schemas.js";

export interface AgentRuntime {
  readonly name: string;
  runTurn(request: TurnRequest): AsyncIterable<AgentEvent>;
  /** New settings for later turns (the team's default model, workers' extra commands). */
  configure?(settings: RuntimeSettings): void;
}

/** Settings a runtime applies to later turns. */
export interface RuntimeSettings {
  model?: string;
  workerAllowedTools?: string[];
  /** Extra MCP servers, by name, each for the lead, the workers or both. */
  mcpServers?: Record<string, McpServer>;
  /** Extra environment variables for the agent's process. */
  env?: Record<string, string>;
}
