// Messages that reach an agent in the middle of a turn, through the real
// Claude Code runtime, driven by a fake `claude` (test/fixtures/fake-claude.mjs).
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import { ClaudeCodeRuntime } from "../../src/server/runtime/claude-code.js";
import type { AgentEvent } from "../../src/server/runtime/types.js";

const FAKE = fileURLToPath(new URL("../fixtures/fake-claude.mjs", import.meta.url));
const ada = initialState("acme", 1, false).agents[1]!;

function turn(runtime: ClaudeCodeRuntime, onEvent: (e: AgentEvent) => void) {
  return (async () => {
    const events: AgentEvent[] = [];
    for await (const e of runtime.runTurn({
      agent: ada,
      prompt: "Build the thing",
      brief: "",
      cwd: tmpdir(),
      mcpUrl: "http://127.0.0.1:1/mcp/ada",
      mcpToken: "t",
      budgetUsd: 1,
      signal: new AbortController().signal,
    })) {
      events.push(e);
      onEvent(e);
    }
    return events;
  })();
}

describe.skipIf(process.platform === "win32")("live messages through the Claude Code runtime", () => {
  it("delivers a message mid-turn, reports when it's seen, and ends with one result covering both", async () => {
    const runtime = new ClaudeCodeRuntime({ command: FAKE });
    let delivered = false;
    const events = await turn(runtime, (e) => {
      if (e.type === "tool" && !delivered) delivered = runtime.deliver("ada", "msg_1", "Also make it blue");
    });
    expect(delivered).toBe(true);
    expect(events).toContainEqual({ type: "seen", messageId: "msg_1" });
    const done = events.filter((e) => e.type === "done");
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ summary: "Build the thing | Also make it blue" });
    expect(runtime.deliver("ada", "msg_2", "Too late")).toBe(false); // the turn is over: queue it instead
  });

  it("keeps the turn open for a message that arrives as it finishes, and handles it before ending", async () => {
    const runtime = new ClaudeCodeRuntime({ command: FAKE });
    let sent = false;
    const events = await turn(runtime, (e) => {
      // Right as the text before the result arrives: the fake hasn't picked it up yet.
      if (e.type === "text" && !sent) sent = runtime.deliver("ada", "msg_late", "One more thing");
    });
    expect(sent).toBe(true);
    expect(events).toContainEqual({ type: "seen", messageId: "msg_late" });
    const done = events.filter((e) => e.type === "done");
    expect(done).toHaveLength(1); // the first result was held back
    expect(done[0]).toMatchObject({ summary: "One more thing", costUsd: 0.02 });
  });
});
