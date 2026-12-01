#!/usr/bin/env node
// A stand-in for `claude -p --input-format stream-json --replay-user-messages
// --output-format stream-json`, for tests: no model, no network. It behaves
// like the real thing in the ways Cubicle relies on: it echoes each input
// message when it picks it up, picks up messages that arrive mid-turn at the
// next step, and answers everything it has seen in one result.
import { createInterface } from "node:readline";

const out = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);
const queue = [];
let busy = false;
let ended = false;
let cost = 0;

out({ type: "system", subtype: "init", session_id: "fake-session" });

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
  await new Promise((r) => setTimeout(r, 300));
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } });
  pickUp(); // anything that arrived during the step
  cost += 0.01;
  out({ type: "assistant", message: { content: [{ type: "text", text: `Handled ${seen.length}` }] } });
  out({ type: "result", subtype: "success", total_cost_usd: cost, result: seen.map((s) => s.split("\n")[0]).join(" | ") });
  busy = false;
  if (queue.length > 0) void work();
  else if (ended) process.exit(0);
}

for await (const line of createInterface({ input: process.stdin })) {
  const msg = JSON.parse(line);
  queue.push(msg.message.content[0].text);
  void work();
}
ended = true;
if (!busy && queue.length === 0) process.exit(0);
