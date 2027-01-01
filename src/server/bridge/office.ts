// Where the bridge finds the office: Cubicle writes .cubicle/server.json while
// it runs. If nothing answers there, the bridge starts Cubicle for this repo in
// the background, and stops it again (gracefully: agents mid-turn finish on
// their own) when your Claude Code session ends. An office you started
// yourself is never stopped by the bridge.
//
// The file is not trusted. A cloned repo can commit its own .cubicle/server.json,
// and a crash leaves an old one behind whose port another office may take
// later. So the bridge only talks to http://127.0.0.1 or http://localhost, and
// only to the office whose per-run id (served at /api/office) matches the file.
// A .cubicle/ that git tracks is refused outright, before it's read.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { refuseForeignFolder } from "../own-folder.js";
import { officeIdentity, officeInstance } from "../../shared/schemas.js";

/** The office listens on 127.0.0.1 only, so anything else can't be it. */
const OFFICE_URL = /^http:\/\/(127\.0\.0\.1|localhost):([1-9]\d{0,4})$/;

const serverFile = z.strictObject({
  url: z
    .string()
    .regex(OFFICE_URL)
    .refine((url) => Number(OFFICE_URL.exec(url)?.[2]) <= 65_535),
  pid: z.number().int().positive(),
  instance: officeInstance,
});
export type ServerFile = z.infer<typeof serverFile>;

const pathFor = (repoRoot: string) => join(repoRoot, ".cubicle", "server.json");

/** Called by Cubicle once the office is up. */
export function writeServerFile(repoRoot: string, info: ServerFile): void {
  mkdirSync(join(repoRoot, ".cubicle"), { recursive: true });
  writeFileSync(pathFor(repoRoot), `${JSON.stringify(info)}\n`, { mode: 0o600 });
}

/** Called by Cubicle as it closes; leaves a newer office's file alone. */
export function removeServerFile(repoRoot: string, pid: number): void {
  let ours = false;
  try {
    ours = readServerFile(repoRoot)?.pid === pid;
  } catch {
    // A file pointing off this machine isn't ours either.
  }
  if (ours) rmSync(pathFor(repoRoot), { force: true });
}

/**
 * The office this repo's file names, or null if there's no usable file (an old
 * or half-written one is ignored: starting Cubicle writes a new one). A file
 * that points off this machine is refused outright, because it can only come
 * from someone else.
 */
export function readServerFile(repoRoot: string): ServerFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(pathFor(repoRoot), "utf8"));
  } catch {
    return null;
  }
  const parsed = serverFile.safeParse(raw);
  if (parsed.success) return parsed.data;
  if (parsed.error.issues.some((i) => i.path[0] === "url")) {
    throw new Error(
      `${pathFor(repoRoot)} points to an office that isn't on this machine. Cubicle only talks to its office at http://127.0.0.1 or http://localhost. If you didn't write that file, delete it; Cubicle writes a new one when it starts.`,
    );
  }
  return null;
}

/** What the office at a URL said when asked who it is: its id, "slow" if it didn't answer in time, null if it isn't a Cubicle office. */
export type OfficeAnswer = { instance: string } | "slow" | null;

export interface OfficeDeps {
  /** The office named in .cubicle/server.json, if there is one. Throws if the file points off this machine. */
  read: () => ServerFile | null;
  /** Is the process that wrote the file still running? */
  isAlive: (pid: number) => boolean;
  /** Asks the office at this URL for its id. */
  ask: (url: string) => Promise<OfficeAnswer>;
  /** Starts Cubicle in the background. */
  start: () => void;
  /** Waits between looks while it starts (tests pass an instant one). */
  sleep: (ms: number) => Promise<void>;
  /** Where Cubicle's own start-up messages go, for the error if it never comes up. */
  logPath: string;
}

const LOOKS = 60;
const EVERY_MS = 500;

/**
 * The running office's URL, starting Cubicle first if this repo's office isn't
 * running. An office counts only if the process that wrote the file is alive
 * and the office at its URL answers with the same id. One that's alive but
 * slow to answer is waited for, not doubled: a second office would drive the
 * same desks.
 */
export async function findOrStartOffice(deps: OfficeDeps): Promise<string> {
  let started = false;
  let slow: ServerFile | null = null;
  for (let look = 0; look <= LOOKS; look++) {
    if (look > 0) await deps.sleep(EVERY_MS);
    const info = deps.read();
    const answer = info && deps.isAlive(info.pid) ? await deps.ask(info.url) : null;
    if (info && answer !== null && answer !== "slow" && answer.instance === info.instance) return info.url;
    slow = answer === "slow" ? info : null;
    if (!slow && !started) {
      deps.start();
      started = true;
    }
  }
  if (slow) {
    throw new Error(
      `Cubicle is running for this repo (process ${slow.pid}) but its office at ${slow.url} isn't answering. Stop that process and try again.`,
    );
  }
  throw new Error(`Cubicle didn't start. Its messages are in ${deps.logPath}. Running \`cubicle doctor\` in the repo shows what's missing.`);
}

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0); // signal 0 only checks the process exists
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"; // exists, but isn't ours to signal
  }
}

export async function askOffice(url: string): Promise<OfficeAnswer> {
  try {
    const res = await fetch(`${url}/api/office`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    const parsed = officeIdentity.safeParse(await res.json());
    return parsed.success ? { instance: parsed.data.instance } : null;
  } catch (error) {
    // Something is listening but hasn't answered yet: maybe a busy office. Refused or garbled: not an office.
    return (error as Error).name === "TimeoutError" ? "slow" : null;
  }
}

/**
 * The real deps for one repo. `cliPath` is Cubicle's own entry point, so the
 * background office is the same version as the bridge. Tests replace only
 * `start` and `sleep`, so the file, process and office checks are the real ones.
 */
export function realOffice(
  repoRoot: string,
  cliPath: string,
  replace: Partial<Pick<OfficeDeps, "start" | "sleep">> = {},
): { find: () => Promise<string>; stop: () => void } {
  let child: ChildProcess | null = null;
  const logPath = join(repoRoot, ".cubicle", "background.log");
  const find = async () => {
    await refuseForeignFolder(repoRoot); // each time: a pull can bring one in while your Claude Code session is open
    return findOrStartOffice({
      read: () => readServerFile(repoRoot),
      isAlive: processAlive,
      ask: askOffice,
      sleep: replace.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      logPath,
      start:
        replace.start ??
        (() => {
          if (child && child.exitCode === null) return; // already starting
          mkdirSync(join(repoRoot, ".cubicle"), { recursive: true });
          const log = openSync(logPath, "a");
          // execArgv keeps any loader the bridge runs under (tsx in development).
          child = spawn(process.execPath, [...process.execArgv, cliPath, "--no-open", "--repo", repoRoot], { cwd: repoRoot, stdio: ["ignore", log, log] });
        }),
    });
  };
  return {
    find,
    // Stops only the office the bridge started. SIGTERM is Cubicle's graceful close.
    stop: () => {
      if (child && child.exitCode === null) child.kill("SIGTERM");
    },
  };
}
