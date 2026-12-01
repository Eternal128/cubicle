// `cubicle doctor`: checks everything Cubicle needs and says how to fix
// what's missing. Each check is a small function over an injected runner, so
// the logic is unit-tested without touching the machine.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { SetupCheck } from "../shared/types.js";
import { githubRepoPath } from "./workspace/git.js";

export type Run = (cmd: string, args: string[], cwd: string) => Promise<string>;

/** One check: shown in `cubicle doctor` and in the UI's setup checklist. */
export type Check = SetupCheck;

const MIN_NODE: [number, number] = [22, 12];

export function nodeVersionOk(version: string): boolean {
  const [major = 0, minor = 0] = version.replace(/^v/, "").split(".").map(Number);
  return major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
}

const runReal: Run = async (cmd, args, cwd) => {
  const { stdout, stderr } = await promisify(execFile)(cmd, args, { cwd, env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
  return `${stdout}${stderr}`.trim();
};

async function attempt(run: Run, cmd: string, args: string[], cwd: string): Promise<string | null> {
  try {
    return await run(cmd, args, cwd);
  } catch {
    return null;
  }
}

export async function runChecks(repoDir: string, run: Run = runReal, nodeVersion = process.version): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);

  add({
    name: "Node.js",
    ok: nodeVersionOk(nodeVersion),
    detail: nodeVersion,
    fix: `Install Node.js ${MIN_NODE.join(".")} or newer from https://nodejs.org`,
    required: true,
  });

  const git = await attempt(run, "git", ["--version"], repoDir);
  add({ name: "Git", ok: git !== null, detail: git ?? "not found", fix: "Install Git from https://git-scm.com", required: true });

  const root = git ? await attempt(run, "git", ["rev-parse", "--show-toplevel"], repoDir) : null;
  add({
    name: "Repository",
    ok: root !== null,
    detail: root ?? `${repoDir} is not a git repository`,
    fix: "Run Cubicle inside a git repo, or pass --repo <path>",
    required: true,
  });

  if (root) {
    const head = await attempt(run, "git", ["rev-parse", "--abbrev-ref", "HEAD"], root);
    add({
      name: "Base branch",
      ok: head !== null && head !== "HEAD",
      detail: head && head !== "HEAD" ? head : "no commits yet, or a detached HEAD",
      fix: "Make a first commit, or check out a branch",
      required: true,
    });
  }

  const claude = await attempt(run, "claude", ["--version"], repoDir);
  add({
    name: "Claude Code",
    ok: claude !== null,
    detail: claude ?? "not found",
    fix: "Install Claude Code (https://claude.com/claude-code) and sign in by running `claude` once",
    command: "npm install -g @anthropic-ai/claude-code",
    required: true,
  });

  // Outside a repo there's no remote to look for; the Repository line already says what to do.
  const origin = root ? await attempt(run, "git", ["remote", "get-url", "origin"], root) : null;
  const slug = origin ? githubRepoPath(origin) : null;
  if (root) {
    add({
      name: "GitHub remote",
      ok: slug !== null,
      detail: slug ?? (origin ? `origin is not on GitHub (${origin})` : "no origin remote"),
      fix: "Optional. Without it, finished work waits on local branches for you to review.",
      required: false,
    });
  }

  if (slug) {
    const gh = await attempt(run, "gh", ["auth", "status"], root ?? repoDir);
    add({
      name: "GitHub CLI",
      ok: gh !== null,
      detail: gh !== null ? "signed in" : "not installed or not signed in",
      fix: "Install gh (https://cli.github.com) and run `gh auth login`. Without it, Cubicle pushes branches and gives you a link to open each PR.",
      command: "gh auth login",
      required: false,
    });
  }

  return checks;
}

export function formatChecks(checks: Check[]): { text: string; ok: boolean } {
  const lines = checks.map((c) => {
    const mark = c.ok ? "✓" : c.required ? "✗" : "!";
    const fix = !c.ok && c.fix ? `\n      → ${c.fix}` : "";
    return `  ${mark} ${c.name.padEnd(14)} ${c.detail}${fix}`;
  });
  const ok = checks.every((c) => c.ok || !c.required);
  const summary = ok
    ? checks.every((c) => c.ok)
      ? "Everything's ready."
      : "Ready, with optional extras missing (see !)."
    : "Not ready yet: fix the ✗ items above.";
  return { text: `\n${lines.join("\n")}\n\n  ${summary}\n`, ok };
}
