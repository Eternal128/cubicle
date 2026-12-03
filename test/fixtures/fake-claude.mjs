#!/usr/bin/env node
// A stand-in for `claude -p --input-format stream-json --replay-user-messages
// --output-format stream-json`, for tests: no model, no network. It behaves
// like the real thing in the ways Cubicle relies on: it echoes each input
// message when it picks it up, picks up messages that arrive mid-turn at the
// next step, and answers everything it has seen in one result.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const out = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);
// Optional pacing, for tests that need to act at a given moment.
const STEP_MS = Number(process.env.FAKE_STEP_MS ?? 300);
const RESULT_DELAY_MS = Number(process.env.FAKE_RESULT_DELAY_MS ?? 0);
const EXIT_DELAY_MS = Number(process.env.FAKE_EXIT_DELAY_MS ?? 0);
const queue = [];
let busy = false;
let ended = false;
// Like the real thing, a resumed session keeps counting: total_cost_usd is the
// session's running total, not this turn's. FAKE_STATE_DIR keeps the totals
// between runs (one file per session); without it every run starts from zero.
const resumed = process.argv.includes("--resume") ? process.argv[process.argv.indexOf("--resume") + 1] : null;
const sessionId = resumed ?? "fake-session";
const stateFile = process.env.FAKE_STATE_DIR ? join(process.env.FAKE_STATE_DIR, `${sessionId}.json`) : null;
let cost = resumed && stateFile && existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")).cost : 0;

// Tests of what an agent can see: write out the environment it was given.
if (process.env.FAKE_ENV_OUT) writeFileSync(process.env.FAKE_ENV_OUT, JSON.stringify(process.env));
out({ type: "system", subtype: "init", session_id: sessionId });

async function work() {
  if (busy || queue.length === 0) return;
  busy = true;
  const seen = [];
  const pickUp = () => {
    while (queue.length > 0) {
      const text = queue.shift();
      seen.push(text);
      out({ type: "user", isReplay: true, message: { role: "user", content: [{ type: "text", text }] } });
    }
  };
  pickUp();
  out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "sleep 0.3", description: "a slow step" } }] } });
  await new Promise((r) => setTimeout(r, STEP_MS));
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } });
  pickUp(); // anything that arrived during the step
  cost = Math.round((cost + 0.01) * 100) / 100;
  if (stateFile) writeFileSync(stateFile, JSON.stringify({ cost }));
  out({ type: "assistant", message: { content: [{ type: "text", text: `Handled ${seen.length}` }] } });
  if (RESULT_DELAY_MS) await new Promise((r) => setTimeout(r, RESULT_DELAY_MS));
  // "Fail this turn" ends the turn in an error, still reporting the session's running total.
  if (seen.some((s) => s.includes("Fail this turn"))) out({ type: "result", subtype: "error_during_execution", is_error: true, total_cost_usd: cost });
  else out({ type: "result", subtype: "success", total_cost_usd: cost, result: seen.map((s) => s.split("\n")[0]).join(" | ") });
  busy = false;
  if (queue.length > 0) void work();
  else if (ended) setTimeout(() => process.exit(0), EXIT_DELAY_MS);
}

for await (const line of createInterface({ input: process.stdin })) {
  const msg = JSON.parse(line);
  queue.push(msg.message.content[0].text);
  void work();
}
ended = true;
if (!busy && queue.length === 0) setTimeout(() => process.exit(0), EXIT_DELAY_MS);
