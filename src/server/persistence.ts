// The server's Persistence: the latest state in .cubicle/state.json
// (rewritten atomically), and every event appended to .cubicle/events.jsonl.
import { planMarkdown } from "./core/plan.js";
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Persistence } from "./core/store.js";
import type { HistoryEvent, TeamState } from "../shared/types.js";

const EVENT_TYPES = new Set(["snapshot", "agent", "task", "message", "action", "log", "team"]);
/** Replay reads at most the newest this much of events.jsonl. */
export const HISTORY_MAX_BYTES = 5 * 1024 * 1024;

export class FilePersistence implements Persistence {
  private readonly statePath: string;
  private readonly eventsPath: string;

  constructor(private readonly dir: string) {
    this.statePath = join(dir, "state.json");
    this.eventsPath = join(dir, "events.jsonl");
  }

  load(): Partial<TeamState> | null {
    if (!existsSync(this.statePath)) return null;
    return JSON.parse(readFileSync(this.statePath, "utf8")) as Partial<TeamState>;
  }

  save(state: TeamState): void {
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.statePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 2));
    renameSync(tmp, this.statePath);
    writeFileSync(join(this.dir, "plan.md"), planMarkdown(state));
  }

  append(lines: string[]): void {
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.eventsPath, `${lines.join("\n")}\n`);
  }

  /** The newest recorded events, oldest first. Lines that aren't events (a torn write, an old format) are skipped. */
  readEvents(maxBytes = HISTORY_MAX_BYTES): HistoryEvent[] {
    if (!existsSync(this.eventsPath)) return [];
    const fd = openSync(this.eventsPath, "r");
    let text: string;
    try {
      const size = fstatSync(fd).size;
      const start = Math.max(0, size - maxBytes);
      const buf = Buffer.alloc(size - start);
      readSync(fd, buf, 0, buf.length, start);
      text = buf.toString("utf8");
      // Started mid-file: the first line is cut, so drop it.
      if (start > 0) text = text.slice(text.indexOf("\n") + 1);
    } finally {
      closeSync(fd);
    }
    const events: HistoryEvent[] = [];
    for (const line of text.split("\n")) {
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
}
