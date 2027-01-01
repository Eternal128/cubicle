// ClaudeCodeRuntime.follow must never treat a half-written exit.json as a result:
// it waits for the next poll, then picks up the complete file. The poll's wait is
// driven by fake timers, so nothing sleeps on the wall clock.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClaudeCodeRuntime } from "../../src/server/runtime/claude-code.js";
import type { AgentEvent } from "../../src/server/runtime/types.js";

afterEach(() => vi.useRealTimers());

function setup() {
  const runs = mkdtempSync(join(tmpdir(), "follow-torn-"));
  const dir = join(runs, "1-ada-abc123");
  const runtime = new ClaudeCodeRuntime({ command: "unused", runsDir: runs, isRunner: () => true }) /* runner.pid is this test process */;
  // mkdir via a first write: the run folder
  return { runs, dir, runtime };
}

describe("follow with a torn exit.json", () => {
  for (const [name, torn] of [
    ["truncated JSON", '{"code":0,"undeliv'],
    ["empty file", ""],
    ["wrong shape", '{"code":"0","undelivered":[]}'],
  ] as const) {
    it(`keeps waiting on ${name}, then picks up the complete file`, async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const { dir, runtime, runs } = setup();
      const { mkdirSync } = await import("node:fs");
      mkdirSync(dir);
      writeFileSync(join(dir, "spec.json"), JSON.stringify({ agentId: "ada", cwd: tmpdir() }));
      writeFileSync(join(dir, "runner.pid"), String(process.pid)); // alive: only exit.json can end the turn
      writeFileSync(join(dir, "out.jsonl"), `${JSON.stringify({ type: "result", subtype: "success", total_cost_usd: 0.5, result: "ok" })}\n`);
      writeFileSync(join(dir, "exit.json"), torn);

      const [run] = runtime.reattach();
      expect(run).toBeDefined();
      const events: AgentEvent[] = [];
      let finished = false;
      let failure: unknown = null;
      const reading = (async () => {
        for await (const e of run!.follow(new AbortController().signal)) events.push(e);
      })().then(
        () => (finished = true),
        (e) => (failure = e),
      );

      await vi.advanceTimersByTimeAsync(1000); // many polls over the torn file
      expect(failure).toBeNull();
      expect(finished).toBe(false);
      expect(events).toEqual([]); // not even the result is released before exit

      writeFileSync(join(dir, "exit.json"), JSON.stringify({ code: 0, undelivered: ["m9"], at: 1 }));
      await vi.advanceTimersByTimeAsync(1000);
      await reading;

      expect(failure).toBeNull();
      expect(events).toContainEqual({ type: "undelivered", messageId: "m9" });
      expect(events.at(-1)).toMatchObject({ type: "done", costUsd: 0.5 });
      expect(runs).toBeTruthy();
    });
  }

  it("ignores a leftover exit.json.tmp and does not end the turn", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { dir, runtime } = setup();
    const { mkdirSync } = await import("node:fs");
    mkdirSync(dir);
    writeFileSync(join(dir, "spec.json"), JSON.stringify({ agentId: "ada", cwd: tmpdir() }));
    writeFileSync(join(dir, "runner.pid"), String(process.pid));
    writeFileSync(join(dir, "out.jsonl"), "");
    writeFileSync(join(dir, "exit.json.tmp"), '{"code":0,"undelivered":["ghost"]}');
    const [run] = runtime.reattach();
    let finished = false;
    const reading = (async () => {
      for await (const _ of run!.follow(new AbortController().signal)) void _;
    })().then(() => (finished = true));
    await vi.advanceTimersByTimeAsync(1000);
    expect(finished).toBe(false);
    writeFileSync(join(dir, "exit.json"), JSON.stringify({ code: 0, undelivered: [] }));
    await vi.advanceTimersByTimeAsync(1000);
    await reading;
    expect(finished).toBe(true);
  });
});
