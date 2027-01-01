// The server's Persistence: the latest state in .cubicle/state.json
// (rewritten atomically, and set aside under another name if it can't be read
// back, never written over), and every event appended to .cubicle/events.jsonl.
// The event log is rotated past a size (events-<time>.jsonl), keeping the
// newest few, so a long-running repo doesn't fill the disk. Replay reads the
// newest few megabytes back, across a rotation if the current log is short.
import { planMarkdown } from "./core/plan.js";
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseSavedState } from "./saved-state.js";
import type { Persistence, SavedState } from "./core/store.js";
import type { HistoryEvent } from "../shared/types.js";

/** Rotate events.jsonl once it's this big. */
export const ROTATE_BYTES = 32 * 1024 * 1024;
/** Rotated logs kept besides the current one. */
export const KEEP_ROTATED = 3;
/** Appends between size checks (one append per save, at most every 250 ms). */
const CHECK_EVERY = 40;
/** events-000012-2026-12-01T10-45-00-123Z.jsonl */
const ROTATED = /^events-(\d{6})-[\dTZ-]+\.jsonl$/;
const EVENT_TYPES = new Set(["snapshot", "agent", "task", "message", "action", "log", "team"]);
/** Replay reads at most the newest this much of the event log. */
export const HISTORY_MAX_BYTES = 5 * 1024 * 1024;

export class FilePersistence implements Persistence {
  private readonly statePath: string;
  private readonly eventsPath: string;
  private appends = 0;
  /** What to tell the user when load() had to set the saved state aside. */
  notice: string | null = null;

  constructor(
    private readonly dir: string,
    private readonly limits: { rotateBytes: number; keep: number } = { rotateBytes: ROTATE_BYTES, keep: KEEP_ROTATED },
  ) {
    this.statePath = join(dir, "state.json");
    this.eventsPath = join(dir, "events.jsonl");
  }

  load(): Partial<SavedState> | null {
    if (!existsSync(this.statePath)) return null;
    const json = readFileSync(this.statePath, "utf8"); // no permission, a bad disk: that stops the start, the file may be fine
    try {
      return parseSavedState(json);
    } catch (error) {
      // The next save would replace it, and it may hold a whole board: keep it, and say so.
      const kept = `state.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
      renameSync(this.statePath, join(this.dir, kept));
      this.notice = `Cubicle couldn't read its saved state (${(error as Error).message}), so the board and chat start empty. The old file is kept as .cubicle/${kept}, and the team's branches and desks are untouched.`;
      return null;
    }
  }

  save(state: SavedState): void {
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.statePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 2));
    renameSync(tmp, this.statePath);
    writeFileSync(join(this.dir, "plan.md"), planMarkdown(state));
  }

  append(lines: string[]): void {
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.eventsPath, `${lines.join("\n")}\n`);
    if (this.appends++ % CHECK_EVERY === 0) this.rotateIfBig();
  }

  /** The rotated logs, oldest first: each is numbered one past the last, so the order never depends on the clock. */
  rotated(): string[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .filter((f) => ROTATED.test(f))
      .sort()
      .map((f) => join(this.dir, f));
  }

  /** The newest recorded events, oldest first, from the current log and (if it's short) the rotated ones before it. Lines that aren't events (a torn write, an old format) are skipped. */
  readEvents(maxBytes = HISTORY_MAX_BYTES): HistoryEvent[] {
    const chunks: string[] = [];
    let left = maxBytes;
    for (const file of [this.eventsPath, ...this.rotated().reverse()]) {
      if (left <= 0) break;
      if (!existsSync(file)) continue;
      const fd = openSync(file, "r");
      try {
        const size = fstatSync(fd).size;
        const start = Math.max(0, size - left);
        const buf = Buffer.alloc(size - start);
        readSync(fd, buf, 0, buf.length, start);
        let text = buf.toString("utf8");
        // Started mid-file: the first line is cut, so drop it.
        if (start > 0) text = text.slice(text.indexOf("\n") + 1);
        chunks.unshift(text);
        left -= buf.length;
      } finally {
        closeSync(fd);
      }
    }
    const events: HistoryEvent[] = [];
    for (const line of chunks.join("").split("\n")) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line) as Partial<HistoryEvent>;
        if (typeof e.at === "number" && typeof e.type === "string" && EVENT_TYPES.has(e.type)) events.push(e as HistoryEvent);
      } catch {
        // Not an event: skip it.
      }
    }
    return events;
  }

  private rotateIfBig() {
    try {
      if (statSync(this.eventsPath).size < this.limits.rotateBytes) return;
      const last = this.rotated().at(-1);
      const next = (last ? Number(ROTATED.exec(last.slice(this.dir.length + 1))![1]) : 0) + 1;
      // The number orders them; the time is for people reading the folder.
      const name = `events-${String(next).padStart(6, "0")}-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`;
      renameSync(this.eventsPath, join(this.dir, name));
      const old = this.rotated();
      for (const file of old.slice(0, Math.max(0, old.length - this.limits.keep))) unlinkSync(file);
    } catch {
      // A failed rotation only means the log stays big for now: never lose a save over it.
    }
  }
}
