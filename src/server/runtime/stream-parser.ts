// Turns Claude Code's `--output-format stream-json` lines into AgentEvents.
// Pure apart from remembering tool-call ids, so it's easy to test against
// recorded transcripts. Unknown line types are ignored, never fatal: the CLI
// adds new event types over time.
import { z } from "zod";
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

const line = z.discriminatedUnion("type", [
  z.looseObject({ type: z.literal("system"), subtype: z.string().optional(), session_id: z.string().optional() }),
  z.looseObject({
    type: z.literal("rate_limit_event"),
    rate_limit_info: z.looseObject({ status: z.string(), resetsAt: z.number().optional() }),
  }),
  z.looseObject({ type: z.literal("assistant"), error: z.string().optional(), message: z.looseObject({ content: z.array(contentBlock) }) }),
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

export class StreamParser {
  private toolNames = new Map<string, string>();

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
        return msg.subtype === "init" && msg.session_id ? [{ type: "session", sessionId: msg.session_id }] : [];

      case "rate_limit_event": {
        const info = msg.rate_limit_info;
        this.resetsAt = info.status === "rejected" ? info.resetsAt : undefined;
        return [];
      }

      case "assistant": {
        this.limited = msg.error === "rate_limit";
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
          const rateLimit = this.limited ? { rateLimit: this.resetsAt === undefined ? {} : { resetsAt: this.resetsAt } } : {};
          return [{ type: "error", message: reason, ...rateLimit }, { type: "done", costUsd: msg.total_cost_usd ?? 0, sessionTotal: true, summary: null }];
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
