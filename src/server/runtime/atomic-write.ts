// Writes a file so a reader never sees it half-written. The runner writes
// files that Cubicle polls (exit.json, runner.pid), and Cubicle writes
// spec.json, which it reads again at its next start; a plain writeFileSync
// creates the file empty before it fills it, and the poll can land between.
// The content goes to <name>.tmp first, then renameSync moves it into place,
// which is atomic on one filesystem. A leftover .tmp from a crash is
// overwritten by the next write, and readers never look at it.
import { renameSync, writeFileSync } from "node:fs";

export function writeFileAtomic(path: string, content: string, mode?: number): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, content, mode === undefined ? undefined : { mode });
  renameSync(tmp, path);
}
