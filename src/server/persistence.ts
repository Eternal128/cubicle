// The server's Persistence: the latest state in .cubicle/state.json
// (rewritten atomically), and every event appended to .cubicle/events.jsonl.
// The event log is rotated past a size (events-<time>.jsonl), keeping the
// newest few, so a long-running repo doesn't fill the disk.
import { planMarkdown } from "./core/plan.js";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Persistence } from "./core/store.js";
import type { TeamState } from "../shared/types.js";

/** Rotate events.jsonl once it's this big. */
export const ROTATE_BYTES = 32 * 1024 * 1024;
/** Rotated logs kept besides the current one. */
export const KEEP_ROTATED = 3;
/** Appends between size checks (one append per save, at most every 250 ms). */
const CHECK_EVERY = 40;
/** events-000012-2026-12-01T10-45-00-123Z.jsonl */
const ROTATED = /^events-(\d{6})-[\dTZ-]+\.jsonl$/;

export class FilePersistence implements Persistence {
  private readonly statePath: string;
  private readonly eventsPath: string;
  private appends = 0;

  constructor(
    private readonly dir: string,
    private readonly limits: { rotateBytes: number; keep: number } = { rotateBytes: ROTATE_BYTES, keep: KEEP_ROTATED },
  ) {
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
