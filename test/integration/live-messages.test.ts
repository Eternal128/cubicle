// Messages that reach an agent in the middle of a turn, through the real
// Claude Code runtime, driven by a fake `claude` (test/fixtures/fake-claude.mjs).
import { appendFileSync, existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import { ClaudeCodeRuntime } from "../../src/server/runtime/claude-code.js";
import type { AgentEvent } from "../../src/server/runtime/types.js";

const FAKE = fileURLToPath(new URL("../fixtures/fake-claude.mjs", import.meta.url));
const ada = initialState("acme", 1, false).agents[1]!;
const runs = () => mkdtempSync(join(tmpdir(), "cubicle-runs-"));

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
    // A step long enough for the message to get in, however busy the machine is.
    const runtime = new ClaudeCodeRuntime({ command: FAKE, runsDir: runs(), env: { FAKE_STEP_MS: "2000" } });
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
    const runtime = new ClaudeCodeRuntime({ command: FAKE, runsDir: runs(), env: { FAKE_RESULT_DELAY_MS: "600" } });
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

describe.skipIf(process.platform === "win32")("turns that outlive Cubicle", () => {
  const collect = async (events: AsyncIterable<AgentEvent>, stopAfter?: (e: AgentEvent) => boolean) => {
    const out: AgentEvent[] = [];
    for await (const e of events) {
      out.push(e);
      if (stopAfter?.(e)) break; // like Cubicle closing: stop reading, don't abort
    }
    return out;
  };
  const request = (signal: AbortSignal) => ({
    agent: ada,
    prompt: "Build the thing",
    brief: "",
    cwd: tmpdir(),
    mcpUrl: "http://127.0.0.1:1/mcp/ada",
    mcpToken: "t",
    budgetUsd: 1,
    signal,
  });

  it("keeps going when Cubicle stops reading, and is picked back up where it left off", async () => {
    const dir = runs();
    const first = new ClaudeCodeRuntime({ command: FAKE, runsDir: dir, env: { FAKE_STEP_MS: "1200" } });
    const before = await collect(first.runTurn(request(new AbortController().signal)), (e) => e.type === "tool");
    expect(before.at(-1)).toMatchObject({ type: "tool" });

    // "Cubicle restarts": a new runtime on the same runs folder.
    const second = new ClaudeCodeRuntime({ command: FAKE, runsDir: dir });
    const runs2 = second.reattach();
    expect(runs2.map((r) => r.agentId)).toEqual(["ada"]);
    const after = await collect(runs2[0]!.follow(new AbortController().signal));
    // What was read before the restart isn't repeated, except the event Cubicle was
    // handling as it closed: that one is replayed rather than lost.
    expect(after.some((e) => e.type === "session")).toBe(false);
    expect(after.filter((e) => e.type === "tool")).toHaveLength(1);
    expect(after.at(-1)).toMatchObject({ type: "done", summary: "Build the thing" });
    expect(second.reattach()).toEqual([]); // read to the end: not picked up twice
  });

  it("takes messages again once picked back up", async () => {
    const dir = runs();
    const first = new ClaudeCodeRuntime({ command: FAKE, runsDir: dir, env: { FAKE_STEP_MS: "1500" } });
    await collect(first.runTurn(request(new AbortController().signal)), (e) => e.type === "tool");
    const second = new ClaudeCodeRuntime({ command: FAKE, runsDir: dir });
    const [run] = second.reattach();
    let delivered = false;
    const events: AgentEvent[] = [];
    for await (const e of run!.follow(new AbortController().signal)) {
      events.push(e);
      if (!delivered) delivered = second.deliver("ada", "msg_after", "Picked up?");
    }
    expect(delivered).toBe(true);
    expect(events).toContainEqual({ type: "seen", messageId: "msg_after" });
  });

  it("stops for good when stopped on purpose", async () => {
    const dir = runs();
    const runtime = new ClaudeCodeRuntime({ command: FAKE, runsDir: dir, env: { FAKE_STEP_MS: "5000" } });
    const controller = new AbortController();
    const events = await collect(
      (async function* () {
        for await (const e of runtime.runTurn(request(controller.signal))) {
          if (e.type === "tool") controller.abort();
          yield e;
        }
      })(),
    );
    expect(events.at(-2)).toMatchObject({ type: "error", message: "Stopped" });
    expect(new ClaudeCodeRuntime({ command: FAKE, runsDir: dir }).reattach()).toEqual([]);
  });

  it("hands back a message that arrived as the turn closed, for the next turn", async () => {
    const dir = runs();
    const runtime = new ClaudeCodeRuntime({ command: FAKE, runsDir: dir, env: { FAKE_EXIT_DELAY_MS: "1500" } });
    const events: AgentEvent[] = [];
    for await (const e of runtime.runTurn(request(new AbortController().signal))) {
      events.push(e);
      if (e.type === "text") {
        // The race this guards against: a message lands just after the input closed.
        const run = join(dir, readdirSync(dir)[0]!);
        for (let i = 0; i < 100 && !existsSync(join(run, "closed")); i++) await new Promise((r) => setTimeout(r, 20));
        appendFileSync(join(run, "in.jsonl"), `${JSON.stringify({ id: "msg_late", text: "too late" })}\n`);
      }
    }
    expect(events).toContainEqual({ type: "undelivered", messageId: "msg_late" });
    expect(events.at(-1)).toMatchObject({ type: "done" });
  });
});
