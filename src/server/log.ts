// Server-side error log. Agent activity lives in the office's own log (and
// events.jsonl); this file is for Cubicle's own problems: HTTP errors,
// unexpected exceptions. Written to .cubicle/cubicle.log in real mode.
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";

const MAX_BYTES = 1_000_000;
let file: string | null = null;

export function setLogFile(path: string | null) {
  file = path;
  // Private from the start: this is .cubicle/, which also holds secrets (see private.ts).
  if (path) mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
}

/**
 * Logs anything nobody caught, so a bug in one request or turn doesn't take
 * the whole team down. Output that can't be written (the terminal or the pipe
 * it went to is gone) is dropped: logging that failure would fail the same
 * way, forever.
 */
export function logUnexpected() {
  for (const stream of [process.stdout, process.stderr]) stream.on("error", () => undefined);
  process.on("unhandledRejection", (reason) => logError("unhandled rejection", reason));
  process.on("uncaughtException", (error) => logError("uncaught exception", error));
}

/** Logs an error to stderr and, if set, to the log file (rotated at 1 MB). */
export function logError(context: string, error: unknown) {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  const line = `${new Date().toISOString()} ${context}: ${detail}\n`;
  process.stderr.write(line);
  if (!file) return;
  try {
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, line);
  } catch {
    // Never let logging take the server down.
  }
}
