// Where the bridge finds the office: Cubicle writes .cubicle/server.json while
// it runs. If nothing answers there, the bridge starts Cubicle for this repo in
// the background, and stops it again (gracefully: agents mid-turn finish on
// their own) when your Claude Code session ends. An office you started
// yourself is never stopped by the bridge.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const serverFile = z.strictObject({ url: z.string().url(), pid: z.number().int() });
export type ServerFile = z.infer<typeof serverFile>;

const pathFor = (repoRoot: string) => join(repoRoot, ".cubicle", "server.json");

/** Called by Cubicle once the office is up. */
export function writeServerFile(repoRoot: string, info: ServerFile): void {
  mkdirSync(join(repoRoot, ".cubicle"), { recursive: true });
  writeFileSync(pathFor(repoRoot), `${JSON.stringify(info)}\n`, { mode: 0o600 });
}

/** Called by Cubicle as it closes; leaves a newer office's file alone. */
export function removeServerFile(repoRoot: string, pid: number): void {
  if (readServerFile(repoRoot)?.pid === pid) rmSync(pathFor(repoRoot), { force: true });
}

export function readServerFile(repoRoot: string): ServerFile | null {
  try {
    const parsed = serverFile.safeParse(JSON.parse(readFileSync(pathFor(repoRoot), "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface OfficeDeps {
  /** The office's URL from .cubicle/server.json, if there is one. */
  read: () => ServerFile | null;
  /** Does the office at this URL answer? */
  isUp: (url: string) => Promise<boolean>;
  /** Starts Cubicle in the background. */
  start: () => void;
  /** Waits between looks while it starts (tests pass an instant one). */
  sleep: (ms: number) => Promise<void>;
  /** Where Cubicle's own start-up messages go, for the error if it never comes up. */
  logPath: string;
}

const LOOKS = 60;
const EVERY_MS = 500;

/** The running office's URL, starting Cubicle first if nothing is running. */
export async function findOrStartOffice(deps: OfficeDeps): Promise<string> {
  const running = deps.read();
  if (running && (await deps.isUp(running.url))) return running.url;
  deps.start();
  for (let i = 0; i < LOOKS; i++) {
    await deps.sleep(EVERY_MS);
    const info = deps.read();
    if (info && (await deps.isUp(info.url))) return info.url; // a stale file never answers, so this is the new office
  }
  throw new Error(`Cubicle didn't start. Its messages are in ${deps.logPath}. Running \`cubicle doctor\` in the repo shows what's missing.`);
}

export async function officeAnswers(url: string): Promise<boolean> {
  try {
    return (await fetch(`${url}/api/state`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
}

/**
 * The real deps for one repo. `cliPath` is Cubicle's own entry point, so the
 * background office is the same version as the bridge.
 */
export function realOffice(repoRoot: string, cliPath: string): { find: () => Promise<string>; stop: () => void } {
  let child: ChildProcess | null = null;
  const logPath = join(repoRoot, ".cubicle", "background.log");
  const find = () =>
    findOrStartOffice({
      read: () => readServerFile(repoRoot),
      isUp: officeAnswers,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      logPath,
      start: () => {
        if (child && child.exitCode === null) return; // already starting
        mkdirSync(join(repoRoot, ".cubicle"), { recursive: true });
        const log = openSync(logPath, "a");
        // execArgv keeps any loader the bridge runs under (tsx in development).
        child = spawn(process.execPath, [...process.execArgv, cliPath, "--no-open", "--repo", repoRoot], { cwd: repoRoot, stdio: ["ignore", log, log] });
      },
    });
  return {
    find,
    // Stops only the office the bridge started. SIGTERM is Cubicle's graceful close.
    stop: () => {
      if (child && child.exitCode === null) child.kill("SIGTERM");
    },
  };
}

