// The Codex JSONL parser against transcripts shaped like `codex exec --json`
// output (event shapes from codex-rs/exec/src/exec_events.rs at
// rust-v0.173.0, and the example in the Codex docs). Not recorded from the
// real CLI: none was available. See docs/decisions/022-codex-runtime.md.
import { describe, expect, it } from "vitest";
import { CodexParser, unwrapShell } from "../../src/server/runtime/codex-parser.js";
import type { AgentEvent } from "../../src/server/runtime/types.js";

const feedAll = (parser: CodexParser, lines: unknown[]): AgentEvent[] => lines.flatMap((l) => parser.feed(typeof l === "string" ? l : JSON.stringify(l)));

const USAGE = { input_tokens: 24763, cached_input_tokens: 24448, output_tokens: 122, reasoning_output_tokens: 64 };

describe("CodexParser", () => {
  it("maps a whole turn: session, thinking, tools, text and done with tokens and an unknown cost", () => {
    const parser = new CodexParser("/repo/.cubicle/desks/ada");
    const events = feedAll(parser, [
      { type: "thread.started", thread_id: "0199a213-81c0-7800-8aa1-bbab2a035a53" },
      { type: "turn.started" },
      { type: "item.completed", item: { id: "item_0", type: "reasoning", text: "**Planning**" } },
      { type: "item.started", item: { id: "item_1", type: "command_execution", command: "bash -lc ls", aggregated_output: "", exit_code: null, status: "in_progress" } },
      { type: "item.completed", item: { id: "item_1", type: "command_execution", command: "bash -lc ls", aggregated_output: "docs\nsrc\n", exit_code: 0, status: "completed" } },
      { type: "item.completed", item: { id: "item_2", type: "file_change", changes: [{ path: "/repo/.cubicle/desks/ada/src/app.ts", kind: "update" }], status: "completed" } },
      { type: "item.completed", item: { id: "item_3", type: "agent_message", text: "Repo contains docs and src." } },
      { type: "turn.completed", usage: USAGE },
    ]);
    expect(events).toEqual([
      { type: "session", sessionId: "0199a213-81c0-7800-8aa1-bbab2a035a53" },
      { type: "thinking" },
      { type: "thinking" },
      { type: "tool", name: "Bash", summary: "Running ls" },
      { type: "tool", name: "Edit", summary: "Editing src/app.ts" },
      { type: "text", text: "Repo contains docs and src." },
      {
        type: "done",
        costUsd: null,
        sessionTotal: true,
        tokens: { input: 24763, cachedInput: 24448, output: 122, reasoningOutput: 64 },
        summary: "Repo contains docs and src.",
      },
    ]);
  });

  it("shows a tool call once, whether Codex sends item.started, item.completed or both", () => {
    const parser = new CodexParser();
    const started = { id: "item_1", type: "mcp_tool_call", server: "cubicle", tool: "send_message", arguments: { to: "Lead", text: "hi" }, result: null, error: null, status: "in_progress" };
    const events = feedAll(parser, [
      { type: "item.started", item: started },
      { type: "item.updated", item: started },
      { type: "item.completed", item: { ...started, status: "completed" } },
    ]);
    expect(events).toEqual([{ type: "tool", name: "mcp__cubicle__send_message", summary: "Messaging Lead" }]);
  });

  it("describes Cubicle's MCP tools the way it does for Claude Code agents", () => {
    const parser = new CodexParser();
    const [event] = parser.feed(
      JSON.stringify({ type: "item.started", item: { id: "i", type: "mcp_tool_call", server: "cubicle", tool: "open_pull_request", arguments: {}, status: "in_progress" } }),
    );
    expect(event).toEqual({ type: "tool", name: "mcp__cubicle__open_pull_request", summary: "Opening a pull request" });
  });

  it("reports failed and declined commands, failed edits and failed MCP calls as tool errors", () => {
    const parser = new CodexParser("/d");
    const events = feedAll(parser, [
      { type: "item.completed", item: { id: "a", type: "command_execution", command: "bash -lc 'npm test'", aggregated_output: "FAIL src/app.test.ts\nmore", exit_code: 1, status: "failed" } },
      { type: "item.completed", item: { id: "b", type: "command_execution", command: "/bin/zsh -lc 'git push'", aggregated_output: "", exit_code: null, status: "declined" } },
      { type: "item.completed", item: { id: "c", type: "file_change", changes: [{ path: "/d/a.ts", kind: "add" }], status: "failed" } },
      { type: "item.completed", item: { id: "d", type: "mcp_tool_call", server: "cubicle", tool: "assign_task", arguments: {}, error: { message: "Task task_ab12 is assigned to Linus" }, status: "failed" } },
    ]);
    expect(events.filter((e) => e.type === "tool_error")).toEqual([
      { type: "tool_error", name: "Bash", message: "Exit code 1: FAIL src/app.test.ts" },
      { type: "tool_error", name: "Bash", message: "Not allowed to run: git push" },
      { type: "tool_error", name: "Edit", message: "Couldn't change a.ts" },
      { type: "tool_error", name: "mcp__cubicle__assign_task", message: "Task task_ab12 is assigned to Linus" },
    ]);
    // Each still shows as a tool call first, so the log reads in order.
    expect(events.filter((e) => e.type === "tool")).toHaveLength(4);
  });

  it("ends a failed turn with an error and a done whose cost is unknown", () => {
    const parser = new CodexParser();
    const events = feedAll(parser, [
      { type: "error", message: "stream disconnected before completion: retrying 1/5" },
      { type: "turn.failed", error: { message: "You've hit your usage limit." } },
    ]);
    expect(events).toEqual([
      { type: "tool_error", name: "Codex", message: "stream disconnected before completion: retrying 1/5" },
      { type: "error", message: "You've hit your usage limit." },
      { type: "done", costUsd: null, sessionTotal: true, summary: null },
    ]);
    expect(parser.lastError).toBe("stream disconnected before completion: retrying 1/5");
  });

  it("treats a stream error as a log line, not the end of the turn (Codex may recover)", () => {
    const parser = new CodexParser();
    const events = feedAll(parser, [{ type: "error", message: "Reconnecting... 1/5" }, { type: "item.completed", item: { id: "m", type: "agent_message", text: "Done." } }, { type: "turn.completed", usage: USAGE }]);
    expect(events.map((e) => e.type)).toEqual(["tool_error", "text", "done"]);
  });

  it("ignores junk, unknown events and unknown item types, and survives missing optional fields", () => {
    const parser = new CodexParser();
    const events = feedAll(parser, [
      "",
      "not json",
      "{\"type\":",
      { type: "thread.renamed", name: "x" },
      { type: "item.completed", item: { id: "x", type: "hologram", text: "?" } },
      { type: "item.completed", item: { type: "agent_message", text: "no id" } },
      { type: "turn.completed", usage: { input_tokens: 10, output_tokens: 2 } },
    ]);
    expect(events).toEqual([{ type: "done", costUsd: null, sessionTotal: true, tokens: { input: 10, cachedInput: 0, output: 2, reasoningOutput: 0 }, summary: null }]);
  });

  it("logs a non-fatal error item and skips empty messages", () => {
    const parser = new CodexParser();
    const events = feedAll(parser, [
      { type: "item.completed", item: { id: "e", type: "error", message: "model rerouted: a -> b" } },
      { type: "item.completed", item: { id: "m", type: "agent_message", text: "   " } },
    ]);
    expect(events).toEqual([{ type: "tool_error", name: "Codex", message: "model rerouted: a -> b" }]);
  });

  it("names several changed files at once", () => {
    const parser = new CodexParser("/d");
    const [event] = parser.feed(
      JSON.stringify({ type: "item.completed", item: { id: "f", type: "file_change", changes: [{ path: "/d/a.ts", kind: "add" }, { path: "/d/b.ts", kind: "update" }, { path: "/d/c.ts", kind: "delete" }], status: "completed" } }),
    );
    expect(event).toEqual({ type: "tool", name: "Edit", summary: "Editing a.ts and 2 more" });
  });

  it("shows to-do lists and web searches like Claude Code's equivalents", () => {
    const parser = new CodexParser();
    const events = feedAll(parser, [
      { type: "item.started", item: { id: "t", type: "todo_list", items: [{ text: "Read", completed: false }] } },
      { type: "item.updated", item: { id: "t", type: "todo_list", items: [{ text: "Read", completed: true }] } },
      { type: "item.started", item: { id: "w", type: "web_search", query: "zod v4", action: { type: "search" } } },
    ]);
    expect(events).toEqual([
      { type: "tool", name: "TodoWrite", summary: "Planning the steps" },
      { type: "tool", name: "WebSearch", summary: "Reading the docs" },
    ]);
  });
});

describe("unwrapShell", () => {
  it("shows the command inside a login shell", () => {
    expect(unwrapShell("bash -lc 'npm test'")).toBe("npm test");
    expect(unwrapShell("/bin/zsh -lc \"git status\"")).toBe("git status");
    expect(unwrapShell("bash -lc ls")).toBe("ls");
    expect(unwrapShell("sh -c 'echo hi'")).toBe("echo hi");
  });

  it("leaves other commands alone", () => {
    expect(unwrapShell("npm test")).toBe("npm test");
    expect(unwrapShell("  git diff  ")).toBe("git diff");
  });
});
