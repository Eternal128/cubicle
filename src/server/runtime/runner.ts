// The turn runner: a small detached process that owns one agent turn, so the
// turn keeps going when Cubicle closes. Cubicle starts it, then talks to it
// only through files in the run's folder:
//
//   spec.json   what to run (written by Cubicle)
//   out.jsonl   Claude Code's stream-json output, line by line (Cubicle reads it)
//   in.jsonl    messages for the agent mid-turn, one {id, text} per line (Cubicle appends)
//   closed      exists once the agent's input is closed: no more messages this turn
//   exit.json   how it ended, and any messages that arrived too late
//   runner.pid  this process, so Cubicle can stop the turn
//   stop        exists once Cubicle has stopped the turn (written before it looks for runner.pid)
//
// Node built-ins plus one local file (atomic-write), so it runs from the built
// JavaScript or straight from this TypeScript file.
import { spawn } from "node:child_process";
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// ".ts" on purpose: node runs this file straight from source (strip-types) and
// won't map ".js" to ".ts". The build rewrites it to ".js".
import { writeFileAtomic } from "./atomic-write.ts";

interface RunSpec {
  agentId: string;
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  prompt: string;
  /** Stop the turn after this long, whatever happens. */
  maxMs: number;
  /** How long Claude Code gets to end after SIGTERM before it's killed (tests shorten it). */
  killAfterMs?: number;
}

const POLL_MS = 150;
const KILL_AFTER_MS = 3_000;
/** After Claude Code exits: how long to wait for the last of its output. */
const LAST_OUTPUT_MS = 1_000;

const runDir = process.argv[2];
if (!runDir) {
  console.error("usage: runner <run folder>");
  process.exit(2);
}
const file = (name: string) => join(runDir, name);
const spec = JSON.parse(readFileSync(file("spec.json"), "utf8")) as RunSpec;
writeFileAtomic(file("runner.pid"), String(process.pid));

// Stopped before this process was up: Cubicle had no pid to signal, so it left
// a file. Checked after runner.pid is written, so one of the two always works:
// a stop that found no pid wrote its file before this line.
const stopped = () => existsSync(file("stop"));
if (stopped()) {
  writeFileSync(file("closed"), "");
  writeFileAtomic(file("exit.json"), JSON.stringify({ code: null, undelivered: [], at: Date.now() }));
  process.exit(0);
}

const inputLine = (text: string) => `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text }] } })}\n`;

const child = spawn(spec.command, spec.args, {
  cwd: spec.cwd,
  stdio: ["pipe", "pipe", "pipe"],
  env: { ...process.env, ...spec.env, CLAUDE_CODE_ENTRYPOINT: "cubicle" },
});

let sent = 0; // messages written after the prompt
let echoes = 0; // input messages Claude Code has picked up (the prompt included)
let closed = false;
let inOffset = 0;
const undelivered: string[] = [];
let finished = false;

function close() {
  if (closed) return;
  closed = true;
  child.stdin.end();
  writeFileSync(file("closed"), "");
}

/** Reads new lines from in.jsonl: into the turn while it's open, otherwise noted as too late. */
function readInput() {
  const path = file("in.jsonl");
  if (!existsSync(path)) return;
  const size = statSync(path).size;
  if (size <= inOffset) return;
  const fd = openSync(path, "r");
  const buf = Buffer.alloc(size - inOffset);
  readSync(fd, buf, 0, buf.length, inOffset);
  closeSync(fd);
  const text = buf.toString("utf8");
  const end = text.lastIndexOf("\n");
  if (end === -1) return; // a line still being written
  inOffset += Buffer.byteLength(text.slice(0, end + 1));
  for (const line of text.slice(0, end).split("\n")) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line) as { id: string; text: string };
    if (closed) undelivered.push(msg.id);
    else {
      child.stdin.write(inputLine(msg.text));
      sent++;
    }
  }
}

child.stdin.on("error", () => (closed = true));
child.stdin.write(inputLine(spec.prompt));

let pending = "";
child.stdout.on("data", (chunk: Buffer) => {
  appendFileSync(file("out.jsonl"), chunk);
  pending += chunk.toString("utf8");
  let nl: number;
  while ((nl = pending.indexOf("\n")) !== -1) {
    const line = pending.slice(0, nl);
    pending = pending.slice(nl + 1);
    let msg: { type?: string; isReplay?: boolean };
    try {
      msg = JSON.parse(line) as typeof msg;
    } catch {
      continue;
    }
    if (msg.type === "user" && msg.isReplay) echoes++;
    if (msg.type === "result") {
      readInput(); // a message may have just arrived
      // Done only when every message sent into this turn has been picked up;
      // otherwise Claude Code goes on to handle the rest.
      if (echoes - 1 >= sent) close();
    }
  }
});
child.stderr.on("data", (chunk: Buffer) => appendFileSync(file("err.log"), chunk));

/** Ends Claude Code: asked first, then killed, so nothing keeps working after this process is gone. */
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  child.kill("SIGTERM");
  setTimeout(() => {
    child.kill("SIGKILL");
    finish(null);
  }, spec.killAfterMs ?? KILL_AFTER_MS);
}

const poll = setInterval(() => {
  if (stopped()) stop();
  readInput();
}, POLL_MS);
const limit = setTimeout(() => {
  appendFileSync(file("err.log"), `\nStopped after ${Math.round(spec.maxMs / 60_000)} minutes.\n`);
  stop();
}, spec.maxMs);

function finish(code: number | null, error?: string) {
  if (finished) return;
  finished = true;
  clearInterval(poll);
  clearTimeout(limit);
  if (error) appendFileSync(file("err.log"), `${error}\n`);
  const wasClosed = closed;
  closed = true;
  readInput(); // anything that came in after the input closed is too late for this turn
  if (!wasClosed) writeFileSync(file("closed"), "");
  writeFileAtomic(file("exit.json"), JSON.stringify({ code, undelivered, at: Date.now() }));
  process.exit(0);
}

child.on("close", (code) => finish(code));
// A process Claude Code left running can hold its output open, so "close" may never come.
child.on("exit", (code) => setTimeout(() => finish(code), LAST_OUTPUT_MS));
child.on("error", (error) => finish(-1, error.message));

// Stopped by Cubicle (Stop team, pause, restart): stop Claude Code, then finish.
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
  process.on(signal, stop);
}
