import { describe, expect, it } from "vitest";
import { shortPath, StreamParser, summarizeTool } from "../../src/server/runtime/stream-parser.js";

// Lines shaped like Claude Code's `-p --output-format stream-json --verbose` output.
const transcript = [
  { type: "system", subtype: "init", session_id: "sess-123", tools: ["Read", "Edit"], model: "claude" },
  { type: "assistant", message: { content: [{ type: "thinking", thinking: "…" }] } },
  { type: "assistant", message: { content: [{ type: "text", text: "Reading the header first." }] } },
  { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/repo/src/layout/Header.tsx" } }] } },
  { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "…file…" }] } },
  { type: "assistant", message: { content: [{ type: "tool_use", id: "t2", name: "Bash", input: { command: "git push", description: "Push the branch" } }] } },
  { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", is_error: true, content: [{ type: "text", text: "Permission denied: git push\nmore" }] }] } },
  { type: "assistant", message: { content: [{ type: "tool_use", id: "t3", name: "mcp__cubicle__open_pull_request", input: { title: "x" } }] } },
  { type: "result", subtype: "success", is_error: false, total_cost_usd: 0.0421, result: "Opened PR #4.", session_id: "sess-123" },
].map((l) => JSON.stringify(l));

describe("StreamParser", () => {
  it("turns a compact_boundary system line into a compaction event", () => {
    const line = { type: "system", subtype: "compact_boundary", session_id: "sess-123", compact_metadata: { trigger: "auto", pre_tokens: 150000 } };
    expect(new StreamParser().feed(JSON.stringify(line))).toEqual([{ type: "compaction" }]);
  });

  const usage = { input_tokens: 4, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 996, output_tokens: 500 };
  const reply = (extra: object = {}, message: object = {}) =>
    JSON.stringify({ type: "assistant", message: { model: "claude-x", content: [], usage, ...message }, ...extra });
  const result = (modelUsage: unknown) => JSON.stringify({ type: "result", subtype: "success", total_cost_usd: 0, modelUsage });

  it("reads context in use from an assistant message's usage", () => {
    expect(new StreamParser().feed(reply())).toEqual([{ type: "context", used: 31_000, model: "claude-x" }]);
  });

  it("reports partly missing or malformed usage as unknown", () => {
    for (const bad of [{ input_tokens: 4 }, { ...usage, cache_read_input_tokens: "lots" }]) {
      expect(new StreamParser().feed(reply({}, { usage: bad }))).toEqual([{ type: "context", used: null, model: "claude-x" }]);
    }
  });

  it("counts null cache figures as none, and keeps the message whatever its model says", () => {
    const noCache = { input_tokens: 5_000, cache_read_input_tokens: null, cache_creation_input_tokens: null };
    expect(new StreamParser().feed(reply({}, { usage: noCache }))).toEqual([{ type: "context", used: 5_000, model: "claude-x" }]);
    const odd = JSON.stringify({ type: "assistant", message: { model: null, content: [{ type: "text", text: "Hi" }], usage } });
    expect(new StreamParser().feed(odd)).toEqual([
      { type: "text", text: "Hi" },
      { type: "context", used: 31_000, model: null },
    ]);
  });

  it("says nothing for a message with no usage, all zeros, or from a subagent", () => {
    const zeros = { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const parser = new StreamParser();
    expect(parser.feed(reply({}, { usage: undefined }))).toEqual([]);
    expect(parser.feed(reply({}, { usage: zeros }))).toEqual([]);
    expect(parser.feed(reply({ parent_tool_use_id: "toolu_1" }))).toEqual([]);
  });

  it("takes the window size of the main agent's model from the result line", () => {
    const parser = new StreamParser();
    parser.feed(reply());
    parser.feed(reply({ parent_tool_use_id: "toolu_1" }, { model: "claude-small" }));
    const events = parser.feed(result({ "claude-small": { contextWindow: 100_000 }, "claude-x[1m]": { contextWindow: 1_000_000 } }));
    expect(events[0]).toEqual({ type: "context_window", model: "claude-x", window: 1_000_000 });
  });

  it("reports no window size when the result doesn't give one for that model", () => {
    for (const modelUsage of [undefined, "?", { other: { contextWindow: 5 } }, { "claude-x": {} }, { "claude-x": { contextWindow: 0 } }]) {
      const parser = new StreamParser();
      parser.feed(reply());
      expect(parser.feed(result(modelUsage)).map((e) => e.type)).toEqual(["done"]);
    }
  });

  it("turns a transcript into agent events", () => {
    const parser = new StreamParser();
    const events = transcript.flatMap((line) => parser.feed(line));
    expect(events).toEqual([
      { type: "session", sessionId: "sess-123" },
      { type: "thinking" },
      { type: "text", text: "Reading the header first." },
      { type: "tool", name: "Read", summary: "Reading layout/Header.tsx" },
      { type: "tool", name: "Bash", summary: "Running Push the branch" },
      { type: "tool_error", name: "Bash", message: "Permission denied: git push" },
      { type: "tool", name: "mcp__cubicle__open_pull_request", summary: "Opening a pull request" },
      { type: "done", costUsd: 0.0421, sessionTotal: true, summary: "Opened PR #4." },
    ]);
  });

  it("reports budget and other failures as errors, then done", () => {
    const parser = new StreamParser();
    expect(parser.feed(JSON.stringify({ type: "result", subtype: "error_max_budget_usd", is_error: true, total_cost_usd: 1 }))).toEqual([
      { type: "error", message: "Hit this turn's spending cap" },
      { type: "done", costUsd: 1, sessionTotal: true, summary: null },
    ]);
  });

  it("ignores blank, broken and unknown lines", () => {
    const parser = new StreamParser();
    for (const line of ["", "   ", "not json", "{}", JSON.stringify({ type: "stream_event", event: {} }), JSON.stringify({ type: "assistant" })]) {
      expect(parser.feed(line)).toEqual([]);
    }
  });
});

describe("summarizeTool", () => {
  it.each([
    ["Edit", { file_path: "/a/b/src/app.ts" }, "Editing src/app.ts"],
    ["Write", { file_path: "README.md" }, "Editing README.md"],
    ["Bash", { command: "npm test" }, "Running npm test"],
    ["Grep", { pattern: "useTheme" }, 'Searching for "useTheme"'],
    ["Glob", { pattern: "src/**/*.ts" }, "Looking for src/**/*.ts"],
    ["TodoWrite", {}, "Planning the steps"],
    ["mcp__cubicle__create_task", { title: "Add tests" }, "New task: Add tests"],
    ["mcp__cubicle__send_message", { to: "Ada" }, "Messaging Ada"],
    ["mcp__cubicle__ask_human", {}, "Asking you a question"],
    ["mcp__other_server__do_thing", {}, "Using do thing"],
    ["SomethingNew", {}, "Using SomethingNew"],
  ])("%s → %s", (name, input, expected) => {
    expect(summarizeTool(name, input)).toBe(expected);
  });

  it("clips long summaries", () => {
    expect(summarizeTool("Bash", { command: "x".repeat(200) }).length).toBeLessThanOrEqual(70);
  });

  it("shortens paths", () => {
    expect(shortPath("/Users/me/repo/src/theme/theme.ts")).toBe("theme/theme.ts");
  });

  it("makes paths relative to the agent's folder", () => {
    expect(shortPath("/repo/.cubicle/desks/ada/CONTRIBUTING.md", "/repo/.cubicle/desks/ada")).toBe("CONTRIBUTING.md");
    expect(summarizeTool("Edit", { file_path: "/w/src/deep/nested/file.ts" }, "/w/")).toBe("Editing src/deep/nested/file.ts");
  });

  it("turns Claude Code's echo of an input message into input_echo", () => {
    const parser = new StreamParser();
    expect(parser.feed(JSON.stringify({ type: "user", isReplay: true, message: { role: "user", content: [{ type: "text", text: "hi" }] } }))).toEqual([
      { type: "input_echo" },
    ]);
  });
});
