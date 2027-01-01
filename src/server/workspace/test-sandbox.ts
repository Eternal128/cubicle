// The OS sandbox for Cubicle's own run of QA's tests (ADR 026). The tests are
// agent-written code, so they get less than the agents themselves: writes only
// in the desk and a temp folder of their own, no reading key folders, and no
// network at all. Seatbelt on macOS, bubblewrap on Linux; nowhere else.
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { SECRET_FOLDERS } from "../../shared/schemas.js";

/** How to start the shell for one sandboxed run. */
export interface SandboxedShell {
  cmd: string;
  args: string[];
}

/** Paths one run is allowed, real paths (no symlinks), since Seatbelt and bwrap compare those. */
export interface SandboxPaths {
  /** The desk the tests run in: writable. */
  desk: string;
  /** A fresh temp folder for this run only, set as TMPDIR: writable. */
  tmp: string;
  /** Key folders, and the repo's own private files, that exist on this machine: unreadable. */
  secrets: { path: string; dir: boolean }[];
  /** Linux: /var/run is a folder of its own, not a link to /run. */
  varRunDir?: boolean;
}

export type TestSandbox = { ok: true; kind: "seatbelt" | "bwrap"; wrap: (command: string, paths: SandboxPaths) => SandboxedShell } | { ok: false; reason: string };

export const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

/**
 * macOS: everything not listed stays allowed (reading the repo and node, say),
 * except what the rules below take away. Paths come in as parameters, so a
 * quote in a folder name can't change the profile.
 * - `network*` covers TCP, UDP and unix sockets, loopback included: a port
 *   can't be carved out of `localhost:*` (a later deny for one port doesn't
 *   win), and loopback reaches Cubicle's own API, which has no login.
 * - `lsopen`, Apple events and the LaunchServices services stop `open` and
 *   `osascript` starting an app (Terminal, say) outside the sandbox.
 *   launchd already refuses jobs from a sandboxed process.
 * - No keychain, no clipboard.
 */
export function seatbeltProfile(secretCount: number): string {
  const secrets = Array.from({ length: secretCount }, (_, i) => `(deny file-read* (subpath (param "SECRET_${i}")))`);
  return [
    "(version 1)",
    "(allow default)",
    "(deny network*)",
    "(deny file-write*)",
    '(allow file-write* (subpath (param "DESK")) (subpath (param "TMP")) (literal "/dev/null") (literal "/dev/zero") (literal "/dev/dtracehelper") (regex #"^/dev/fd/"))',
    ...secrets,
    "(deny lsopen)",
    "(deny appleevent-send)",
    "(deny mach-lookup",
    '  (global-name "com.apple.coreservices.launchservicesd") (global-name-prefix "com.apple.lsd.")',
    '  (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc")',
    '  (global-name "com.apple.pasteboard.1"))',
  ].join("\n");
}

export function seatbeltShell(command: string, paths: SandboxPaths): SandboxedShell {
  const params = [`DESK=${paths.desk}`, `TMP=${paths.tmp}`, ...paths.secrets.map((s, i) => `SECRET_${i}=${s.path}`)].flatMap((p) => ["-D", p]);
  return { cmd: SANDBOX_EXEC, args: [...params, "-p", seatbeltProfile(paths.secrets.length), "/bin/sh", "-c", command] };
}

/**
 * Linux: the whole filesystem read-only, then the desk and the run's temp
 * folder writable. Fresh namespaces (`--unshare-all`): the network is a
 * private loopback, so tests can still open ports but reach nothing else,
 * Cubicle's API included. `/tmp` and `/run` are emptied, which hides the
 * unix sockets there (Docker's, the session bus, ssh-agent, X): a read-only
 * mount doesn't stop connecting to a socket. Key folders are covered over.
 */
export function bwrapArgs(command: string, paths: SandboxPaths): string[] {
  const hide = paths.secrets.flatMap((s) => (s.dir ? ["--tmpfs", s.path] : ["--ro-bind", "/dev/null", s.path]));
  return [
    "--die-with-parent",
    "--unshare-all",
    "--ro-bind", "/", "/",
    "--dev", "/dev",
    "--proc", "/proc",
    "--tmpfs", "/tmp",
    "--tmpfs", "/run",
    ...(paths.varRunDir ? ["--tmpfs", "/var/run"] : []), // usually a link to /run, covered above
    ...hide,
    "--bind", paths.tmp, paths.tmp,
    "--bind", paths.desk, paths.desk,
    "--chdir", paths.desk,
    "--", "/bin/sh", "-c", command,
  ];
}

/** Key folders that exist here, by real path. (A missing one has nothing to hide.) */
export function secretPaths(home = homedir()): { path: string; dir: boolean }[] {
  return existingPaths(SECRET_FOLDERS.map((p) => join(home, p.replace(/^~\/?/, ""))));
}

/** The ones that exist, by real path, for the sandbox to hide. */
export function existingPaths(paths: string[]): { path: string; dir: boolean }[] {
  return paths.flatMap((path) => {
    try {
      return [{ path: realpathSync(path), dir: statSync(path).isDirectory() }];
    } catch {
      return [];
    }
  });
}

function onPath(name: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const full = join(dir, name);
    try {
      accessSync(full, constants.X_OK);
      return full;
    } catch {
      // Not here.
    }
  }
  return null;
}

/** A sandbox that worked once keeps working; one that didn't is tried again next run (you may have installed it since). */
const working = new Map<NodeJS.Platform, TestSandbox>();

/**
 * The sandbox for this machine, after a trial run that it starts (it can be
 * there and still fail: inside another sandbox, or where user namespaces are
 * off). `ok: false` says what's missing, for QA's check.
 */
export function testSandbox(platform: NodeJS.Platform = process.platform, run = spawnSync): TestSandbox {
  const known = working.get(platform);
  if (known) return known;
  const fix = "Install it, or turn the sandbox off in Settings (the tests then run with your full access).";
  let found: TestSandbox;
  if (platform === "darwin") {
    if (!existsSync(SANDBOX_EXEC)) return { ok: false, reason: `macOS's sandbox-exec isn't at ${SANDBOX_EXEC}. Turn the sandbox off in Settings to run the tests with your full access.` };
    const trial = run(SANDBOX_EXEC, ["-p", "(version 1)(allow default)", "/usr/bin/true"], { encoding: "utf8", timeout: 10_000 });
    if (trial.status !== 0) return { ok: false, reason: `macOS's sandbox didn't start (${firstLine(trial.stderr) || `exit ${trial.status}`}). Is Cubicle itself running in a sandbox?` };
    found = { ok: true, kind: "seatbelt", wrap: seatbeltShell };
  } else if (platform === "linux") {
    const bwrap = onPath("bwrap");
    if (!bwrap) return { ok: false, reason: `bubblewrap (bwrap) isn't installed. ${fix}` };
    const trial = run(bwrap, ["--die-with-parent", "--unshare-all", "--ro-bind", "/", "/", "--", "/bin/true"], { encoding: "utf8", timeout: 10_000 });
    if (trial.status !== 0) return { ok: false, reason: `bubblewrap didn't start (${firstLine(trial.stderr) || `exit ${trial.status}`}): it needs unprivileged user namespaces. Fix that, or turn the sandbox off in Settings (the tests then run with your full access).` };
    const varRunDir = isDir("/var/run");
    found = { ok: true, kind: "bwrap", wrap: (command, paths) => ({ cmd: bwrap, args: bwrapArgs(command, { ...paths, varRunDir }) }) };
  } else {
    return { ok: false, reason: `Cubicle can't sandbox commands on ${platform}. Run Cubicle in WSL2 with bubblewrap, or turn the sandbox off in Settings (the tests then run with your full access).` };
  }
  working.set(platform, found);
  return found;
}

/** Test helper: forget the sandbox found so far. */
export function forgetTestSandbox(): void {
  working.clear();
}

function isDir(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

function firstLine(text: string | undefined): string {
  return (text ?? "").trim().split("\n")[0] ?? "";
}
