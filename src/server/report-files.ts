// The file side of `cubicle report`: reads the saved state and event log
// from .cubicle/, and writes the audit export's CSV files. The report itself
// is worked out in core/report.ts, which touches no files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { HistoryEvent } from "./core/report.js";
import type { TeamState } from "../shared/types.js";

/**
 * The envelope every line of events.jsonl has (store.ts writes them). The
 * rest of each event is what the store emitted, so it is trusted like
 * state.json is; a line that isn't a known event (say, one cut short while
 * Cubicle was writing it) is skipped.
 */
const eventLine = z.looseObject({
  at: z.number(),
  type: z.enum(["snapshot", "agent", "task", "message", "action", "log", "team"]),
});

export interface SavedHistory {
  state: Partial<TeamState>;
  events: HistoryEvent[];
  /** Lines of events.jsonl that couldn't be read. */
  skipped: number;
}

/** Reads .cubicle/state.json and .cubicle/events.jsonl. Throws a plain sentence if there is nothing to report on. */
export function readHistory(cubicleDir: string): SavedHistory {
  const statePath = join(cubicleDir, "state.json");
  if (!existsSync(statePath)) {
    throw new Error(`There is no saved Cubicle state in ${cubicleDir}. Start Cubicle in this repo first, or point at another with --repo.`);
  }
  let state: Partial<TeamState>;
  try {
    state = JSON.parse(readFileSync(statePath, "utf8")) as Partial<TeamState>;
  } catch {
    throw new Error(`${statePath} isn't valid JSON, so there's nothing to report on. On its next start Cubicle sets it aside and begins a new one.`);
  }

  const eventsPath = join(cubicleDir, "events.jsonl");
  const events: HistoryEvent[] = [];
  let skipped = 0;
  if (existsSync(eventsPath)) {
    for (const line of readFileSync(eventsPath, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const parsed = eventLine.safeParse(JSON.parse(line));
        if (parsed.success) events.push(parsed.data as unknown as HistoryEvent);
        else skipped++;
      } catch {
        skipped++;
      }
    }
  }
  return { state, events, skipped };
}

/**
 * Writes the CSV files into `dir`, creating it if needed. New files are
 * readable only by you: they hold task text and review findings.
 */
export function writeCsvFiles(dir: string, files: { name: string; content: string }[]): string[] {
  mkdirSync(dir, { recursive: true });
  return files.map((file) => {
    const path = join(dir, file.name);
    writeFileSync(path, file.content, { mode: 0o600 });
    return path;
  });
}
