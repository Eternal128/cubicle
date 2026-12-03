// One office per repo. Two would run the same team twice: two leads planning
// the same request, two builders on one desk, both saving .cubicle/state.json
// over each other. It happens easily: two Claude Code sessions in one repo
// both call team_request, and each starts Cubicle. The office takes this lock
// when it starts and gives it back when it closes; a second one stops with a
// sentence saying the first is running.
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

export interface OfficeLock {
  /** Gives the lock back. Safe to call twice; never removes another office's lock. */
  release(): void;
}

const lockFile = z.object({ pid: z.number().int().positive() });

/** A lock file that's still being written reads as empty for a moment: it's held, unless it stays that way. */
const UNREADABLE_GRACE_MS = 10_000;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0); // signal 0 only checks the process exists
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"; // it exists, it's just not ours
  }
}

/** The process holding the lock, "starting" while the file is being written, or null when nobody does. */
function holder(path: string, now: number): number | "starting" | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  try {
    const parsed = lockFile.safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data.pid;
  } catch {
    // not JSON (yet)
  }
  try {
    return now - statSync(path).mtimeMs < UNREADABLE_GRACE_MS ? "starting" : null;
  } catch {
    return null;
  }
}

/**
 * Takes `.cubicle/office.lock` in `dir`, or throws if a running office has
 * it. A lock left by an office that crashed or was killed is taken over.
 */
export function lockOffice(dir: string, deps: { alive?: (pid: number) => boolean; now?: () => number } = {}): OfficeLock {
  const alive = deps.alive ?? isAlive;
  const now = deps.now ?? Date.now;
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "office.lock");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx", 0o600); // fails if it exists: only one office can create it
      try {
        writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date(now()).toISOString() }));
      } finally {
        closeSync(fd);
      }
      let held = true;
      return {
        release() {
          if (!held) return;
          held = false;
          if (holder(path, now()) === process.pid) rmSync(path, { force: true });
        },
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM") {
        throw new Error(`Cubicle can't write in ${dir} (${code}). It may belong to another user, for example after running Cubicle with sudo. Fix it with: sudo chown -R "$(whoami)" "${dir}"`);
      }
      if (code !== "EEXIST") throw error;
    }
    const pid = holder(path, now());
    if (pid === "starting") throw new Error("Another Cubicle is starting for this repo right now. Use that office once it's up.");
    if (pid !== null && alive(pid)) {
      throw new Error(
        `Cubicle is already running for this repo (process ${pid}). Use that office, or stop it first: a second one would run the same team twice, on the same desks.`,
      );
    }
    rmSync(path, { force: true }); // left behind by an office that crashed or was killed
  }
  throw new Error(`Cubicle couldn't take ${path}. Another Cubicle may be starting for this repo; try again in a moment.`);
}
