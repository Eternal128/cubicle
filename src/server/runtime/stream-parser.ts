// Turns Claude Code's `--output-format stream-json` lines into AgentEvents.
// Pure apart from remembering tool-call ids, so it's easy to test against
// recorded transcripts. Unknown line types are ignored, never fatal: the CLI
// adds new event types over time.
import { z } from "zod";
import type { AgentEvent } from "./types.js";

const contentBlock = z.looseObject({
  type: z.string(),
  text: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  input: z.unknown().optional(),
  tool_use_id: z.string().optional(),
  is_error: z.boolean().optional(),
  content: z.unknown().optional(),
});

const line = z.discriminatedUnion("type", [
  z.looseObject({ type: z.literal("system"), subtype: z.string().optional(), session_id: z.string().optional() }),
  z.looseObject({ type: z.literal("assistant"), message: z.looseObject({ content: z.array(contentBlock) }) }),
  z.looseObject({
    type: z.literal("user"),
    isReplay: z.boolean().optional(),
    message: z.looseObject({ content: z.union([z.string(), z.array(contentBlock)]) }),
  }),
  z.looseObject({
    type: z.literal("result"),
    subtype: z.string().optional(),
    is_error: z.boolean().optional(),
    total_cost_usd: z.number().optional(),
    result: z.string().optional(),
    session_id: z.string().optional(),
  }),
]);

const MAX_SUMMARY = 70;

export class StreamParser {
  private toolNames = new Map<string, string>();

  /** `cwd` makes file paths in summaries relative to where the agent works. */
  constructor(private readonly cwd?: string) {}

  /** Parses one line. Returns zero or more events. */
  feed(raw: string): AgentEvent[] {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    let json: unknown;
    try {
      json = JSON.parse(trimmed);
    } catch {
      return [];
    }
    const parsed = line.safeParse(json);
    if (!parsed.success) return [];
    const msg = parsed.data;

    switch (msg.type) {
      case "system":
        return msg.subtype === "init" && msg.session_id ? [{ type: "session", sessionId: msg.session_id }] : [];

      case "assistant": {
        const events: AgentEvent[] = [];
        for (const block of msg.message.content) {
          if (block.type === "thinking") events.push({ type: "thinking" });
          else if (block.type === "text" && block.text?.trim()) events.push({ type: "text", text: block.text.trim() });
          else if (block.type === "tool_use" && block.name) {
            if (block.id) this.toolNames.set(block.id, block.name);
            events.push({ type: "tool", name: block.name, summary: summarizeTool(block.name, block.input, this.cwd) });
          }
        }
        return events;
      }

      case "user": {
        // With --replay-user-messages, Claude Code echoes each input message when it picks it up.
        if (msg.isReplay) return [{ type: "input_echo" }];
        if (typeof msg.message.content === "string") return [];
        const events: AgentEvent[] = [];
        for (const block of msg.message.content) {
          if (block.type === "tool_result" && block.is_error) {
            const name = (block.tool_use_id && this.toolNames.get(block.tool_use_id)) || "tool";
            events.push({ type: "tool_error", name, message: firstLine(textOf(block.content)) });
          }
        }
        return events;
      }

      case "result": {
        if (msg.is_error || (msg.subtype && msg.subtype !== "success")) {
          const reason =
            msg.subtype === "error_max_budget_usd"
              ? "Hit this turn's spending cap"
              : msg.subtype === "error_max_turns"
                ? "Hit the turn limit"
                : firstLine(msg.result ?? msg.subtype ?? "The turn failed");
          return [{ type: "error", message: reason }, { type: "done", costUsd: msg.total_cost_usd ?? 0, sessionTotal: true, summary: null }];
        }
        // total_cost_usd is the session's running total, not this turn's: a resumed turn reports every earlier turn too.
        return [{ type: "done", costUsd: msg.total_cost_usd ?? 0, sessionTotal: true, summary: msg.result?.trim() || null }];
      }
    }
  }
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((c) => (c && typeof c === "object" && "text" in c && typeof c.text === "string" ? c.text : ""))
      .join(" ");
  }
  return "";
}

function firstLine(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

function clip(text: string, max = MAX_SUMMARY): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/**
 * A path as a person would say it: relative to the agent's folder when it's
 * inside it ("src/app.ts"), otherwise the last two segments.
 */
export function shortPath(path: string, cwd?: string): string {
  if (cwd && path.startsWith(`${cwd.replace(/\/+$/, "")}/`)) return path.slice(cwd.replace(/\/+$/, "").length + 1);
  return path.split("/").filter(Boolean).slice(-2).join("/") || path;
}

const CUBICLE_TOOLS: Record<string, string> = {
  list_tasks: "Checking the task board",
  create_task: "Writing up a task",
  assign_task: "Handing out a task",
  get_my_task: "Reading the task",
  update_task: "Updating the task",
  open_pull_request: "Opening a pull request",
  reply_to_review: "Replying to the review",
  send_message: "Sending a message",
  ask_human: "Asking you a question",
};

/** A short, human description of a tool call for the speech bubble. */
export function summarizeTool(name: string, input: unknown, cwd?: string): string {
  const args = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const str = (key: string) => (typeof args[key] === "string" ? (args[key] as string) : "");

  const mcp = /^mcp__[^_]+(?:_[^_]+)*?__(.+)$/.exec(name);
  if (mcp) {
    const tool = mcp[1] ?? "";
    if (tool === "send_message" && str("to")) return clip(`Messaging ${str("to")}`);
    if (tool === "create_task" && str("title")) return clip(`New task: ${str("title")}`);
    return CUBICLE_TOOLS[tool] ?? clip(`Using ${tool.replace(/_/g, " ")}`);
  }

  switch (name) {
    case "Read":
      return clip(`Reading ${shortPath(str("file_path"), cwd)}`);
    case "Edit":
    case "MultiEdit":
    case "Write":
    case "NotebookEdit":
      return clip(`Editing ${shortPath(str("file_path") || str("notebook_path"), cwd)}`);
    case "Bash":
      return clip(`Running ${str("description") || str("command")}`);
    case "Grep":
      return clip(`Searching for "${str("pattern")}"`);
    case "Glob":
      return clip(`Looking for ${str("pattern")}`);
    case "TodoWrite":
      return "Planning the steps";
    case "ToolSearch":
      return "Looking up a tool";
    case "Skill":
      return clip(`Reading the ${(str("skill") || "a").replace(/^[^:]+:/, "").replace(/-/g, " ")} skill`);
    case "WebFetch":
    case "WebSearch":
      return "Reading the docs";
    case "Task":
    case "Agent":
      return clip(`Delegating: ${str("description") || "a subtask"}`);
    default:
      return clip(`Using ${name}`);
  }
}
