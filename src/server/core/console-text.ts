// The desk console's text handling, and the demo's pretend console. Pure, so
// it's unit-tested and the hosted demo can use it in the browser.

export const MAX_LINES = 2000;

export interface ConsoleRead {
  /** New lines since the caller's cursor. */
  lines: string[];
  /** Pass this back to read what comes next. */
  next: number;
  done: boolean;
  exitCode: number | null;
}

/**
 * Adds a chunk of output to the buffer, line by line. A trailing partial line
 * waits in `partial` until the rest arrives. Keeps the last MAX_LINES lines;
 * `dropped` counts what fell off the top, so cursors stay valid.
 */
export function appendOutput(buffer: { lines: string[]; partial: string; dropped: number }, chunk: string, final = false) {
  const text = buffer.partial + chunk.replace(/\r\n/g, "\n");
  const parts = text.split("\n");
  buffer.partial = final ? "" : (parts.pop() ?? "");
  const complete = final ? parts.filter((p, i) => i < parts.length - 1 || p !== "") : parts;
  buffer.lines.push(...complete.map(stripAnsi));
  const over = buffer.lines.length - MAX_LINES;
  if (over > 0) {
    buffer.lines.splice(0, over);
    buffer.dropped += over;
  }
}

/** Lines after cursor `since` (a count of all lines ever written). */
export function readSince(buffer: { lines: string[]; dropped: number }, since: number): { lines: string[]; next: number } {
  const start = Math.max(0, since - buffer.dropped);
  return { lines: buffer.lines.slice(start), next: buffer.dropped + buffer.lines.length };
}

// Colour and cursor codes from tools like npm and vitest.
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, "g");
export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

/** Local addresses in console output, like a dev server's "http://localhost:5173/". */
export function localUrls(text: string): string[] {
  return [...new Set(text.match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{2,5})?(?:\/[^\s"'<>)]*)?/g) ?? [])];
}

/** What the demo's console prints: plausible, and honest that it's pretend. */
export function demoConsoleOutput(command: string, branch: string | null): { lines: string[]; exitCode: number } {
  const cmd = command.trim();
  if (/^git status\b/.test(cmd)) {
    return { lines: [`On branch ${branch ?? "main"}`, "nothing to commit, working tree clean"], exitCode: 0 };
  }
  if (/^git log\b/.test(cmd)) return { lines: ["a1b2c3d Add dark mode toggle to the header", "9f8e7d6 Initial commit"], exitCode: 0 };
  if (/^(npm|pnpm|yarn) (run )?test\b/.test(cmd)) {
    return { lines: ["", " ✓ src/theme/theme.test.ts (4 tests) 12ms", " ✓ src/cart/total.test.ts (6 tests) 9ms", "", " Test Files  2 passed (2)", "      Tests  10 passed (10)"], exitCode: 0 };
  }
  if (/^(npm|pnpm|yarn) (run )?dev\b/.test(cmd)) {
    return { lines: ["", "  VITE v8.0.0  ready in 312 ms", "", "  ➜  Local:   http://localhost:5173/"], exitCode: 0 };
  }
  if (/^ls\b/.test(cmd)) return { lines: ["README.md  package.json  src  tests"], exitCode: 0 };
  return { lines: [`(demo) This is a pretend repo, so "${cmd}" didn't really run.`, "Try git status, git log, npm test or npm run dev."], exitCode: 0 };
}

export interface ConsoleSummary {
  id: string;
  command: string;
  cwd: string;
  done: boolean;
  exitCode: number | null;
}

/** What runs desk-console commands: real processes on the server, pretend ones in the demo. */
export interface ConsoleHost {
  start(agentId: string, command: string, cwd: string): ConsoleSummary;
  read(id: string, since: number): ConsoleRead;
  stop(id: string): void;
  list(agentId: string): ConsoleSummary[];
  stopAll(): void;
}

/** The demo's console: canned output, nothing runs. */
export class DemoConsoles implements ConsoleHost {
  private runs = new Map<string, ConsoleSummary & { lines: string[]; agentId: string }>();
  private next = 1;

  constructor(private readonly branchOf: (agentId: string) => string | null) {}

  start(agentId: string, command: string, cwd: string): ConsoleSummary {
    const out = demoConsoleOutput(command, this.branchOf(agentId));
    const run = { id: `run_demo${this.next++}`, agentId, command, cwd, done: true, exitCode: out.exitCode, lines: out.lines };
    this.runs.set(run.id, run);
    return { id: run.id, command, cwd, done: true, exitCode: out.exitCode };
  }

  read(id: string, since: number): ConsoleRead {
    const run = this.runs.get(id);
    if (!run) throw new Error(`Unknown console run ${id}`);
    return { lines: run.lines.slice(since), next: run.lines.length, done: true, exitCode: run.exitCode };
  }

  stop() {}

  list(agentId: string): ConsoleSummary[] {
    return [...this.runs.values()].filter((r) => r.agentId === agentId).map(({ id, command, cwd, done, exitCode }) => ({ id, command, cwd, done, exitCode }));
  }

  stopAll() {}
}
