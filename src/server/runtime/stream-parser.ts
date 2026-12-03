// Turns Claude Code's `--output-format stream-json` lines into AgentEvents.
// Pure apart from remembering tool-call ids, so it's easy to test against
// recorded transcripts. Unknown line types are ignored, never fatal: the CLI
// adds new event types over time.
import { z } from "zod";
import { TURN_CAP_MESSAGE } from "../../shared/cost-profiles.js";
import { firstLine, summarizeTool } from "./tool-summary.js";
import type { AgentEvent } from "./types.js";

// Kept here too, where the tests and older imports look for them.
export { shortPath, summarizeTool } from "./tool-summary.js";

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

// Checked apart from the line itself, so odd usage never drops what the agent said or did.
const count = z.number().int().nonnegative();
// The API sends null for the cache counts when caching isn't in play: none read, none written.
const cacheCount = count.nullable().transform((n) => n ?? 0);
const requestUsage = z.looseObject({ input_tokens: count, cache_read_input_tokens: cacheCount, cache_creation_input_tokens: cacheCount });
const modelUsages = z.record(z.string(), z.unknown());
const windowUsage = z.looseObject({ contextWindow: z.number().int().positive() });

const line = z.discriminatedUnion("type", [
  z.looseObject({ type: z.literal("system"), subtype: z.string().optional(), session_id: z.string().optional() }),
  z.looseObject({
    type: z.literal("rate_limit_event"),
    rate_limit_info: z.looseObject({ status: z.string(), resetsAt: z.number().optional() }),
  }),
  z.looseObject({
    type: z.literal("assistant"),
    /** "rate_limit" when the message is Claude Code saying the turn hit a limit. Read loosely, like the model. */
    error: z.unknown().optional(),
    /** Set on a subagent's messages. */
    parent_tool_use_id: z.unknown().optional(),
    message: z.looseObject({ content: z.array(contentBlock), model: z.unknown().optional(), usage: z.unknown().optional() }),
  }),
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
    modelUsage: z.unknown().optional(),
  }),
]);

export class StreamParser {
  private toolNames = new Map<string, string>();

  /** The model of the main agent's latest request, to pick its window size from the result. */
  private model: string | null = null;
  /** Reset time from the latest rate_limit_event, if it said we're blocked. */
  private resetsAt: number | undefined;
  /** Whether the latest assistant message ended on a rate limit. */
  private limited = false;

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
        if (msg.subtype === "compact_boundary") return [{ type: "compaction" }];
        return msg.subtype === "init" && msg.session_id ? [{ type: "session", sessionId: msg.session_id }] : [];

      case "rate_limit_event": {
        const info = msg.rate_limit_info;
        this.resetsAt = info.status === "rejected" ? info.resetsAt : undefined;
        return [];
      }

      case "assistant": {
        if (!msg.parent_tool_use_id) this.limited = msg.error === "rate_limit"; // a subagent's limit isn't the turn's
        const events: AgentEvent[] = [];
        for (const block of msg.message.content) {
          if (block.type === "thinking") events.push({ type: "thinking" });
          else if (block.type === "text" && block.text?.trim()) events.push({ type: "text", text: block.text.trim() });
          else if (block.type === "tool_use" && block.name) {
            if (block.id) this.toolNames.set(block.id, block.name);
            events.push({ type: "tool", name: block.name, summary: summarizeTool(block.name, block.input, this.cwd) });
          }
        }
        if (!msg.parent_tool_use_id) events.push(...this.context(msg.message));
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
        const size = this.windowSize(msg.modelUsage);
        if (msg.is_error || (msg.subtype && msg.subtype !== "success")) {
          const reason =
            msg.subtype === "error_max_budget_usd"
              ? TURN_CAP_MESSAGE
              : msg.subtype === "error_max_turns"
                ? "Hit the turn limit"
                : firstLine(msg.result ?? msg.subtype ?? "The turn failed");
          const rateLimit = this.limited ? { rateLimit: this.resetsAt === undefined ? {} : { resetsAt: this.resetsAt } } : {};
          return [...size, { type: "error", message: reason, ...rateLimit }, { type: "done", costUsd: msg.total_cost_usd ?? 0, sessionTotal: true, summary: null }];
        }
        // total_cost_usd is the session's running total, not this turn's: a resumed turn reports every earlier turn too.
        return [...size, { type: "done", costUsd: msg.total_cost_usd ?? 0, sessionTotal: true, summary: msg.result?.trim() || null }];
      }
    }
  }

  /** What the latest request held: new input plus what was read from and written to the cache. */
  private context(message: { model?: unknown; usage?: unknown }): AgentEvent[] {
    if (message.usage === undefined) return [];
    const parsed = requestUsage.safeParse(message.usage);
    const used = parsed.success
      ? parsed.data.input_tokens + parsed.data.cache_read_input_tokens + parsed.data.cache_creation_input_tokens
      : null;
    if (used === 0) return []; // a placeholder message (an API error, say): no request was made
    this.model = typeof message.model === "string" ? message.model : null;
    return [{ type: "context", used, model: this.model }];
  }

  private windowSize(modelUsage: unknown): AgentEvent[] {
    const model = this.model;
    const models = modelUsages.safeParse(modelUsage);
    if (!model || !models.success) return [];
    // Keys can carry a variant the message doesn't, like "[1m]". Two matches would be a guess.
    const matches = Object.keys(models.data).filter((key) => key.replace(/\[.*\]$/, "") === model);
    const usage = matches.length === 1 ? windowUsage.safeParse(models.data[matches[0]!]) : null;
    return usage?.success ? [{ type: "context_window", model, window: usage.data.contextWindow }] : [];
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
