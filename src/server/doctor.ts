// `cubicle doctor`: checks everything Cubicle needs and says how to fix
// what's missing. Each check is a small function over an injected runner, so
// the logic is unit-tested without touching the machine.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { RuntimeKind } from "../shared/schemas.js";
import type { SetupCheck } from "../shared/types.js";
import { installedSdkVersion, SDK_INSTALL, SDK_VERSION } from "./runtime/agent-sdk.js";
import { githubRepoPath } from "./workspace/git.js";

export type Run = (cmd: string, args: string[], cwd: string) => Promise<string>;

/** One check: shown in `cubicle doctor` and in the UI's setup checklist. */
export type Check = SetupCheck;

const MIN_NODE: [number, number] = [22, 12];

/**
 * The oldest Claude Code Cubicle runs agents on: the version
 * `npm run check:desk-walls` passed on (PR #121, and again in #138). Agents'
 * file tools are kept in their folder by settings that an older version may
 * ignore without a word, so an untested one is refused. Lower this only after
 * that check passes on the older version.
 */
export const MIN_CLAUDE_CODE = "2.1.334";

/** Is this `claude --version` output new enough? One we can't read isn't. */
export function claudeVersionOk(output: string): boolean {
  const found = /^(\d+)\.(\d+)\.(\d+)\b/.exec(output.trim())?.slice(1).map(Number);
  if (!found) return false;
  const min = MIN_CLAUDE_CODE.split(".").map(Number);
  const differs = min.findIndex((part, i) => part !== found[i]);
  return differs === -1 || found[differs]! > min[differs]!;
}

export function nodeVersionOk(version: string): boolean {
  const [major = 0, minor = 0] = version.replace(/^v/, "").split(".").map(Number);
  return major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
}

/** Long enough for a slow first start or a slow network, short enough that Cubicle's start doesn't look frozen. */
const ANSWER_WITHIN_MS = 20_000;

/** Runs a check's command, and ends it if it doesn't answer in time (`gh auth status` asks GitHub, which may not reply). */
export const runWithin =
  (ms: number): Run =>
  async (cmd, args, cwd) => {
    const { stdout, stderr } = await promisify(execFile)(cmd, args, { cwd, env: { ...process.env, GH_PROMPT_DISABLED: "1" }, timeout: ms, killSignal: "SIGKILL" });
    return `${stdout}${stderr}`.trim();
  };

async function attempt(run: Run, cmd: string, args: string[], cwd: string): Promise<string | null> {
  try {
    return await run(cmd, args, cwd);
  } catch {
    return null;
  }
}

export interface CheckOptions {
  /** Is the sandbox turned on in the config? (Default: yes.) */
  sandbox?: boolean;
  platform?: NodeJS.Platform;
  /** Which agent CLI the config picks. (Default: Claude Code.) */
  runtime?: RuntimeKind;
  /** The environment agents start from, to see CODEX_API_KEY or ANTHROPIC_API_KEY (tests pass their own). */
  env?: Record<string, string | undefined>;
  /** The installed Agent SDK's version, or null without it. Left out: looked up (tests pass their own). */
  sdkVersion?: string | null;
}

export async function runChecks(repoDir: string, runCommand: Run = runWithin(ANSWER_WITHIN_MS), nodeVersion = process.version, options: CheckOptions = {}): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);
  // Commands ended for not answering: they're there, so "not found" would send you the wrong way.
  const silent = new Set<string>();
  const run: Run = async (cmd, args, cwd) => {
    try {
      return await runCommand(cmd, args, cwd);
    } catch (error) {
      if ((error as { killed?: boolean }).killed) silent.add(cmd);
      throw error;
    }
  };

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

  if (options.runtime === "codex") {
    for (const check of await codexChecks(run, repoDir, options)) add(check);
    // Codex sandboxes its own agents; this sandbox is only for Cubicle's run of QA's tests, which goes on QA's word without it.
    add({ ...(await sandboxCheck(run, repoDir, options)), name: "QA test runs", required: false });
  } else if (options.runtime === "agent-sdk") {
    // The Agent SDK brings its own Claude Code, so that isn't checked. It's an optional install, and only the
    // version Cubicle is tested with will do: the desk walls rest on the Claude Code inside it.
    const sdk = options.sdkVersion === undefined ? installedSdkVersion() : options.sdkVersion;
    add({
      name: "Agent SDK",
      ok: sdk === SDK_VERSION,
      detail: sdk === null ? "not installed" : sdk === SDK_VERSION ? sdk : `${sdk}: Cubicle needs ${SDK_VERSION}`,
      fix: `Run \`${SDK_INSTALL}\` (with npx: see "Running on an API key" in the README), or set "runtime": "claude" in .cubicle/config.json`,
      command: SDK_INSTALL,
      required: true,
    });
    // Turns are paid from the API key's account.
    const key = Boolean((options.env ?? process.env).ANTHROPIC_API_KEY);
    add({
      name: "Anthropic API key",
      ok: key,
      detail: key ? "ANTHROPIC_API_KEY is set" : "ANTHROPIC_API_KEY is not set",
      fix: "Create a key at https://platform.claude.com/settings/keys and set ANTHROPIC_API_KEY before starting Cubicle, or set \"runtime\": \"claude\" in .cubicle/config.json",
      required: true,
    });
    add(await sandboxCheck(run, repoDir, options));
  } else {
    const claude = await attempt(run, "claude", ["--version"], repoDir);
    const tooOld = claude !== null && !claudeVersionOk(claude);
    add({
      name: "Claude Code",
      ok: claude !== null && !tooOld,
      detail: claude === null ? (silent.has("claude") ? "didn't answer `claude --version`" : "not found") : tooOld ? `${claude}: Cubicle needs ${MIN_CLAUDE_CODE} or newer` : claude,
      fix: tooOld
        ? "Update Claude Code with `claude update`. Older versions may not keep agents' file tools inside their own folder."
        : "Install Claude Code (https://claude.com/claude-code) and sign in by running `claude` once",
      command: tooOld ? "claude update" : "npm install -g @anthropic-ai/claude-code",
      required: true,
    });

    add(await sandboxCheck(run, repoDir, options));
  }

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
      detail: gh !== null ? "signed in" : silent.has("gh") ? "didn't answer `gh auth status`" : "not installed or not signed in",
      fix: "Install gh (https://cli.github.com) and run `gh auth login`. Without it, Cubicle pushes branches and gives you a link to open each PR.",
      command: "gh auth login",
      required: false,
    });
  }

  return checks;
}

/**
 * With `"runtime": "codex"`: the Codex CLI on PATH and signed in (`codex
 * login status` exits 0 when it is; a CODEX_API_KEY in the environment
 * counts too, since `codex exec` uses it). Plus two plain warnings about what
 * Codex agents can't do yet: see docs/decisions/022-codex-runtime.md.
 */
async function codexChecks(run: Run, cwd: string, options: CheckOptions): Promise<Check[]> {
  const version = await attempt(run, "codex", ["--version"], cwd);
  const checks: Check[] = [
    {
      name: "Codex CLI",
      ok: version !== null,
      detail: version ? `${version} (experimental in Cubicle)` : "not found",
      fix: "Install the Codex CLI (https://github.com/openai/codex), or set \"runtime\": \"claude\" in .cubicle/config.json",
      command: "npm install -g @openai/codex",
      required: true,
    },
  ];
  if (version === null) return checks;

  const signedIn = (await attempt(run, "codex", ["login", "status"], cwd)) !== null;
  const apiKey = Boolean((options.env ?? process.env).CODEX_API_KEY);
  checks.push({
    name: "Codex sign-in",
    ok: signedIn || apiKey,
    detail: signedIn ? "signed in" : apiKey ? "CODEX_API_KEY is set" : "not signed in",
    fix: "Run `codex login`, or set CODEX_API_KEY",
    command: "codex login",
    required: true,
  });
  const platform = options.platform ?? process.platform;
  checks.push({
    name: "Sandbox",
    ok: true,
    detail:
      platform === "darwin"
        ? "Codex's own sandbox (macOS Seatbelt): builders write only in their desk, the others only read, no network"
        : "Codex's own sandbox: builders write only in their desk, the others only read, no network (Cubicle can't check it starts here)",
    required: true,
  });
  checks.push({
    name: "Budgets",
    ok: false,
    detail: "Codex reports tokens, not dollars: costs show as unknown and the $ budgets can't stop an agent",
    fix: "Watch the token counts in each agent's panel, and stop the team if they run high. Use Claude Code for hard budget caps.",
    required: false,
  });
  return checks;
}

/**
 * Claude Code's sandbox needs nothing on macOS, and bubblewrap and socat on
 * Linux (and WSL2). Cubicle's run of QA's tests uses the same (Seatbelt, or
 * bubblewrap). Agents are set to fail rather than run unsandboxed, and QA's
 * tests don't run either, so a missing piece is a ✗ with the command to fix it.
 */
async function sandboxCheck(run: Run, cwd: string, options: CheckOptions): Promise<Check> {
  if (options.sandbox === false) {
    return {
      name: "Sandbox",
      ok: false,
      detail: "off: agents' commands, and Cubicle's run of QA's tests, run with your full access",
      fix: "Turn it on in Settings, so commands can only write in their own folder and reach allowed websites.",
      required: false,
    };
  }
  const platform = options.platform ?? process.platform;
  if (platform === "darwin") return { name: "Sandbox", ok: true, detail: "macOS's built-in sandbox", required: true };
  if (platform === "linux") {
    const bwrap = await attempt(run, "bwrap", ["--version"], cwd);
    const socat = await attempt(run, "socat", ["-V"], cwd);
    const missing = [bwrap === null ? "bubblewrap" : null, socat === null ? "socat" : null].filter(Boolean).join(" and ");
    return {
      name: "Sandbox",
      ok: !missing,
      detail: missing ? `${missing} not installed` : "bubblewrap and socat",
      fix: "Install bubblewrap and socat, which Claude Code's sandbox runs on (Cubicle's run of QA's tests uses bubblewrap too). Or turn the sandbox off in Settings.",
      command: "sudo apt-get install -y bubblewrap socat",
      required: true,
    };
  }
  return {
    name: "Sandbox",
    ok: false,
    detail: platform === "win32" ? "Claude Code can't sandbox commands on Windows itself" : `not available on ${platform}`,
    fix: "Run Cubicle inside WSL2 (with bubblewrap and socat), or turn the sandbox off in Settings: agents' commands then run with your full access.",
    required: true,
  };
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
