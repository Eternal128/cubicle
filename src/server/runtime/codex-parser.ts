// Turns the JSONL that `codex exec --json` prints into AgentEvents. The event
// shapes follow codex-rs/exec/src/exec_events.rs in github.com/openai/codex
// (checked at rust-v0.173.0): thread.started, turn.started, turn.completed,
// turn.failed, item.started / item.updated / item.completed, and error.
// Every line is validated with zod; unknown lines and item types are ignored,
// never fatal, because the CLI adds new ones over time.
//
// Pure apart from remembering which items it has already shown, so it's
// tested against recorded-style transcripts (test/unit/codex-parser.test.ts).
import { z } from "zod";
import type { TokenUsage } from "../../shared/types.js";
import { clip, firstLine, shortPath, summarizeTool } from "./tool-summary.js";
import type { AgentEvent } from "./types.js";

const usage = z.looseObject({
  input_tokens: z.number(),
  cached_input_tokens: z.number().optional(),
  output_tokens: z.number(),
  reasoning_output_tokens: z.number().optional(),
});

const item = z.looseObject({
  id: z.string(),
  type: z.string(),
  status: z.string().optional(),
  // agent_message, reasoning, error
  text: z.string().optional(),
  message: z.string().optional(),
  // command_execution
  command: z.string().optional(),
  aggregated_output: z.string().optional(),
  exit_code: z.number().nullable().optional(),
  // file_change
  changes: z.array(z.looseObject({ path: z.string(), kind: z.string().optional() })).optional(),
  // mcp_tool_call
  server: z.string().optional(),
  tool: z.string().optional(),
  arguments: z.unknown().optional(),
  error: z.looseObject({ message: z.string() }).nullable().optional(),
  // web_search
  query: z.string().optional(),
});
type Item = z.infer<typeof item>;

const line = z.discriminatedUnion("type", [
  z.looseObject({ type: z.literal("thread.started"), thread_id: z.string() }),
  z.looseObject({ type: z.literal("turn.started") }),
  z.looseObject({ type: z.literal("turn.completed"), usage: usage.optional() }),
  z.looseObject({ type: z.literal("turn.failed"), error: z.looseObject({ message: z.string() }).optional() }),
  z.looseObject({ type: z.literal("item.started"), item }),
  z.looseObject({ type: z.literal("item.updated"), item }),
  z.looseObject({ type: z.literal("item.completed"), item }),
  z.looseObject({ type: z.literal("error"), message: z.string() }),
]);

/** Codex's usage object as Cubicle's TokenUsage. */
export function tokensOf(u: z.infer<typeof usage>): TokenUsage {
  return { input: u.input_tokens, cachedInput: u.cached_input_tokens ?? 0, output: u.output_tokens, reasoningOutput: u.reasoning_output_tokens ?? 0 };
}

/**
 * The command as the agent wrote it. Codex reports what it ran, which is
 * usually wrapped in a login shell: `bash -lc 'npm test'` reads as `npm test`.
 */
export function unwrapShell(command: string): string {
  const m = /^(?:\S*\/)?(?:ba|z)?sh\s+-l?c\s+([\s\S]+)$/.exec(command.trim());
  if (!m?.[1]) return command.trim();
  const inner = m[1].trim();
  const quoted = /^'([\s\S]*)'$/.exec(inner) ?? /^"([\s\S]*)"$/.exec(inner);
  return (quoted?.[1] ?? inner).trim();
}

export class CodexParser {
  /** Items already shown as a tool call (item.started, then item.completed for the same id). */
  private shown = new Set<string>();
  /** The agent's last message this turn: the turn's summary. */
  private lastMessage: string | null = null;
  /** The last error Codex reported on the stream (it may retry and carry on). */
  lastError: string | null = null;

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
      case "thread.started":
        return [{ type: "session", sessionId: msg.thread_id }];
      case "turn.started":
        return [{ type: "thinking" }];
      case "item.started":
        return this.tool(msg.item);
      case "item.updated":
        return []; // a to-do list ticking along, or a command still running: nothing new to show
      case "item.completed":
        return this.completed(msg.item);
      case "turn.completed":
        // usage is the thread's running total (codex-rs/exec: usage_from_last_total), not this turn's alone.
        return [
          {
            type: "done",
            costUsd: null, // Codex reports tokens, never a price: the cost is unknown, not $0
            sessionTotal: true,
            ...(msg.usage ? { tokens: tokensOf(msg.usage) } : {}),
            summary: this.lastMessage,
          },
        ];
      case "turn.failed": {
        const message = firstLine(msg.error?.message ?? this.lastError ?? "The turn failed");
        return [
          { type: "error", message },
          { type: "done", costUsd: null, sessionTotal: true, summary: null },
        ];
      }
      case "error":
        // Codex also reports errors it recovers from (a dropped connection it retries), so this
        // only logs; the turn fails on turn.failed, or when Codex exits without finishing.
        this.lastError = firstLine(msg.message);
        return [{ type: "tool_error", name: "Codex", message: this.lastError }];
    }
  }

  private completed(it: Item): AgentEvent[] {
    switch (it.type) {
      case "agent_message": {
        const text = it.text?.trim();
        if (!text) return [];
        this.lastMessage = text;
        return [{ type: "text", text }];
      }
      case "reasoning":
        return [{ type: "thinking" }];
      case "error":
        // A warning Codex carried on after (a deprecation notice, a rerouted model).
        return it.message ? [{ type: "tool_error", name: "Codex", message: firstLine(it.message) }] : [];
      case "command_execution": {
        const events = this.tool(it);
        if (it.status === "declined") {
          events.push({ type: "tool_error", name: "Bash", message: `Not allowed to run: ${clip(unwrapShell(it.command ?? ""), 150)}` });
        } else if (it.status === "failed") {
          const output = firstLine(it.aggregated_output ?? "");
          const code = it.exit_code ?? null;
          events.push({ type: "tool_error", name: "Bash", message: [code === null ? "Failed" : `Exit code ${code}`, output].filter(Boolean).join(": ") });
        }
        return events;
      }
      case "file_change": {
        const events = this.tool(it);
        if (it.status === "failed") {
          const path = it.changes?.[0]?.path;
          events.push({ type: "tool_error", name: "Edit", message: path ? `Couldn't change ${shortPath(path, this.cwd)}` : "Couldn't apply the change" });
        }
        return events;
      }
      case "mcp_tool_call": {
        const events = this.tool(it);
        if (it.status === "failed" || it.error) {
          events.push({ type: "tool_error", name: mcpName(it), message: firstLine(it.error?.message ?? "The tool call failed") });
        }
        return events;
      }
      default:
        return this.tool(it);
    }
  }

  /** The tool-call event for an item, once per item; nothing for items that aren't tool calls. */
  private tool(it: Item): AgentEvent[] {
    if (this.shown.has(it.id)) return [];
    const event = toolEvent(it, this.cwd);
    if (!event) return [];
    this.shown.add(it.id);
    return [event];
  }
}

function mcpName(it: Item): string {
  return `mcp__${it.server ?? "unknown"}__${it.tool ?? "tool"}`;
}

/** Codex's tool items, described with the same names and words as Claude Code's tools. */
function toolEvent(it: Item, cwd?: string): AgentEvent | null {
  switch (it.type) {
    case "command_execution": {
      const command = unwrapShell(it.command ?? "");
      return { type: "tool", name: "Bash", summary: summarizeTool("Bash", { command }, cwd) };
    }
    case "file_change": {
      const changes = it.changes ?? [];
      const first = changes[0];
      if (!first) return { type: "tool", name: "Edit", summary: "Editing files" };
      const more = changes.length > 1 ? ` and ${changes.length - 1} more` : "";
      return { type: "tool", name: "Edit", summary: clip(`${summarizeTool("Edit", { file_path: first.path }, cwd)}${more}`) };
    }
    case "mcp_tool_call": {
      const name = mcpName(it);
      return { type: "tool", name, summary: summarizeTool(name, it.arguments, cwd) };
    }
    case "web_search":
      return { type: "tool", name: "WebSearch", summary: summarizeTool("WebSearch", { query: it.query }, cwd) };
    case "todo_list":
      return { type: "tool", name: "TodoWrite", summary: summarizeTool("TodoWrite", {}, cwd) };
    case "collab_tool_call":
      return { type: "tool", name: "Agent", summary: summarizeTool("Agent", {}, cwd) };
    default:
      return null;
  }
}
