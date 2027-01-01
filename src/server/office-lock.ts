// One office per repo. Two would run the same team twice: two leads planning
// the same request, two builders on one desk, both saving .cubicle/state.json
// over each other. It happens easily: two Claude Code sessions in one repo
// both call team_request, and each starts Cubicle. The office takes this lock
// when it starts and gives it back when it closes; a second one stops with a
// sentence saying the first is running.
//
// A process number alone doesn't prove the first is still there: after a crash
// or a reboot, another program can have it. So the lock also keeps when that
// process started, as the system tells it.
import { execFileSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

export interface OfficeLock {
  /** Gives the lock back. Safe to call twice; never removes another office's lock. */
  release(): void;
}

const lockFile = z.object({
  pid: z.number().int().positive(),
  /** processStart() of that process. Missing in an older Cubicle's lock, or where the system doesn't say. */
  processStart: z.string().optional(),
});
type Holder = z.infer<typeof lockFile>;

/** The locks this process holds now. One with our process number that isn't here was left by an earlier process. */
const held = new Set<string>();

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

/**
 * When a process started, in words that stay the same for as long as it runs
 * and that no later process with its number shares. Null if the system doesn't
 * say. Only for comparing: a changed clock must not make a running office look
 * gone, so on Linux it's counted from the boot, not read as a date.
 */
export function processStart(pid: number): string | null {
  try {
    if (process.platform === "linux") {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const ticks = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]; // field 22; the name before it can hold spaces
      return ticks ? `${readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()}:${ticks}` : null;
    }
    if (process.platform === "darwin") {
      const env = { ...process.env, LC_ALL: "C", TZ: "UTC" };
      return execFileSync("/bin/ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env, timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
    }
  } catch {
    // Gone, or not ours to ask about.
  }
  return null;
}

/** The process holding the lock, "starting" while the file is being written, or null when nobody does. */
function holder(path: string, now: number): Holder | "starting" | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  try {
    const parsed = lockFile.safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data;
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
export function lockOffice(dir: string, deps: { alive?: (pid: number) => boolean; now?: () => number; processStart?: (pid: number) => string | null } = {}): OfficeLock {
  const alive = deps.alive ?? isAlive;
  const startOf = deps.processStart ?? processStart;
  /** Is the process that wrote this lock still running, rather than another with its number? When unsure, yes. */
  const running = ({ pid, processStart: then }: Holder) => {
    if (!alive(pid)) return false;
    if (pid === process.pid) return held.has(path);
    const now = then === undefined ? null : startOf(pid);
    return now === null || now === then;
  };
  const now = deps.now ?? Date.now;
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "office.lock");
  const ownStart = startOf(process.pid);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx", 0o600); // fails if it exists: only one office can create it
      try {
        writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date(now()).toISOString(), ...(ownStart ? { processStart: ownStart } : {}) }));
      } finally {
        closeSync(fd);
      }
      held.add(path);
      let ours = true;
      return {
        release() {
          if (!ours) return;
          ours = false;
          held.delete(path);
          const holds = holder(path, now());
          if (holds !== null && holds !== "starting" && holds.pid === process.pid) rmSync(path, { force: true });
        },
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM") {
        throw new Error(`Cubicle can't write in ${dir} (${code}). It may belong to another user, for example after running Cubicle with sudo. Fix it with: sudo chown -R "$(whoami)" "${dir}"`);
      }
      if (code !== "EEXIST") throw error;
    }
    const holds = holder(path, now());
    if (holds === "starting") throw new Error("Another Cubicle is starting for this repo right now. Use that office once it's up.");
    if (holds !== null && running(holds)) {
      throw new Error(
        `Cubicle is already running for this repo (process ${holds.pid}). Use that office, or stop it first: a second one would run the same team twice, on the same desks. If process ${holds.pid} isn't Cubicle, delete ${path} and try again.`,
      );
    }
    rmSync(path, { force: true }); // left behind by an office that crashed or was killed
  }
  throw new Error(`Cubicle couldn't take ${path}. Another Cubicle may be starting for this repo; try again in a moment.`);
}
