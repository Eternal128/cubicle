// The server's Persistence: the latest state in .cubicle/state.json
// (rewritten atomically), and every event appended to .cubicle/events.jsonl.
import { planMarkdown } from "./core/plan.js";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Persistence } from "./core/store.js";
import type { TeamState } from "../shared/types.js";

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
}
