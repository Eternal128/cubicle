#!/usr/bin/env node
// A stand-in for `codex exec --json [options] [resume <id>] -`, for tests: no
// model, no network. It prints the JSONL events `codex exec --json` prints
// (shapes from codex-rs/exec/src/exec_events.rs at rust-v0.173.0, and the
// example stream in the Codex docs), so the adapter's parser and argv are
// tested without the real CLI. Like the real thing:
// - the prompt comes on stdin when the last argument is "-";
// - a new session starts with thread.started and a fresh thread id, and
//   `resume <id>` continues that thread under the same id;
// - turn.completed's usage is the thread's running total, so a resumed thread
//   keeps counting (FAKE_STATE_DIR keeps totals between runs).
//
// Test knobs: FAKE_ARGS_OUT appends {argv, cwd, prompt, mcpToken} per run;
// FAKE_FAIL=1 ends the turn with turn.failed; FAKE_STEP_MS slows the command.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);
const argv = process.argv.slice(2);
const STEP_MS = Number(process.env.FAKE_STEP_MS ?? 0);

if (argv[0] !== "exec" || !argv.includes("--json")) {
  process.stderr.write("fake codex: only `codex exec --json` is faked\n");
  process.exit(2);
}

// Codex reads the prompt from stdin when told to with "-".
let prompt = "";
if (argv.at(-1) === "-") {
  for await (const chunk of process.stdin) prompt += chunk;
}

const resumeAt = argv.indexOf("resume");
const threadId = resumeAt !== -1 ? argv[resumeAt + 1] : "0199a213-81c0-7800-8aa1-bbab2a035a53";

// The bearer token reaches Codex through the variable the config names.
const tokenVarFlag = argv.find((a) => a.startsWith("mcp_servers.cubicle.bearer_token_env_var="));
const tokenVar = tokenVarFlag ? JSON.parse(tokenVarFlag.split("=").slice(1).join("=")) : null;
if (process.env.FAKE_ARGS_OUT) {
  appendFileSync(
    process.env.FAKE_ARGS_OUT,
    `${JSON.stringify({ argv, cwd: process.cwd(), prompt, mcpToken: tokenVar ? (process.env[tokenVar] ?? null) : null, env: process.env })}\n`,
  );
}

const stateFile = process.env.FAKE_STATE_DIR ? join(process.env.FAKE_STATE_DIR, `${threadId}.json`) : null;
const total =
  resumeAt !== -1 && stateFile && existsSync(stateFile)
    ? JSON.parse(readFileSync(stateFile, "utf8"))
    : { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 };

out({ type: "thread.started", thread_id: threadId });
out({ type: "turn.started" });

if (process.env.FAKE_FAIL) {
  out({ type: "error", message: "stream disconnected before completion: retrying 1/5" });
  out({ type: "turn.failed", error: { message: "You've hit your usage limit. Try again later." } });
  process.exit(1);
}

out({ type: "item.completed", item: { id: "item_0", type: "reasoning", text: "**Reading the task**" } });
out({ type: "item.started", item: { id: "item_1", type: "command_execution", command: "bash -lc 'npm test'", aggregated_output: "", exit_code: null, status: "in_progress" } });
if (STEP_MS) await new Promise((r) => setTimeout(r, STEP_MS));
out({ type: "item.completed", item: { id: "item_1", type: "command_execution", command: "bash -lc 'npm test'", aggregated_output: "1 passed\n", exit_code: 0, status: "completed" } });
out({ type: "item.started", item: { id: "item_2", type: "command_execution", command: "bash -lc 'curl https://example.com'", aggregated_output: "", exit_code: null, status: "in_progress" } });
out({ type: "item.completed", item: { id: "item_2", type: "command_execution", command: "bash -lc 'curl https://example.com'", aggregated_output: "curl: (6) Could not resolve host: example.com\n", exit_code: 6, status: "failed" } });
out({ type: "item.completed", item: { id: "item_3", type: "file_change", changes: [{ path: join(process.cwd(), "src/app.ts"), kind: "update" }], status: "completed" } });
out({ type: "item.started", item: { id: "item_4", type: "mcp_tool_call", server: "cubicle", tool: "update_task", arguments: { status: "in_progress", note: "Tests pass" }, result: null, error: null, status: "in_progress" } });
out({
  type: "item.completed",
  item: { id: "item_4", type: "mcp_tool_call", server: "cubicle", tool: "update_task", arguments: { status: "in_progress", note: "Tests pass" }, result: { content: [{ type: "text", text: "ok" }], structured_content: null }, error: null, status: "completed" },
});
out({ type: "item.completed", item: { id: "item_5", type: "agent_message", text: `Handled: ${prompt.split("\n")[0]}` } });

// Each turn adds the same amount; the event carries the thread's total so far.
total.input_tokens += 1200;
total.cached_input_tokens += 1000;
total.output_tokens += 300;
total.reasoning_output_tokens += 100;
if (stateFile) writeFileSync(stateFile, JSON.stringify(total));
out({ type: "turn.completed", usage: total });
