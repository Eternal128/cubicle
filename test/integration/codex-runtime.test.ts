// The Codex runtime end to end, driven by a fake `codex`
// (test/fixtures/fake-codex.mjs): what it starts (argv, working folder, MCP
// config, sandbox flags, environment), how a later turn resumes the session,
// and the events that come out. Then the whole app with "runtime": "codex",
// to check app.ts wires it in and tokens are counted. No real Codex, no network.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.js";
import { CodexRuntime, gitWriteDirs, MCP_TOKEN_ENV } from "../../src/server/runtime/codex.js";
import type { AgentEvent, TurnRequest } from "../../src/server/runtime/types.js";
import { configSchema } from "../../src/shared/schemas.js";
import type { Agent, Role } from "../../src/shared/types.js";

const FAKE = fileURLToPath(new URL("../fixtures/fake-codex.mjs", import.meta.url));
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

interface Run {
  argv: string[];
  cwd: string;
  prompt: string;
  mcpToken: string | null;
  env: Record<string, string>;
}

let repo = "";
let desk = "";

beforeAll(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-codex-")));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "test@example.com");
  git(repo, "config", "user.name", "Test");
  writeFileSync(join(repo, "README.md"), "# test\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "First commit");
  // A desk the way Cubicle makes one: a worktree on a feat/ branch under .cubicle/desks/.
  mkdirSync(join(repo, ".cubicle", "desks"), { recursive: true });
  desk = join(repo, ".cubicle", "desks", "ada");
  git(repo, "worktree", "add", "-q", "-b", "feat/dark-mode", desk);
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "fake-codex-"));
  const argsOut = join(dir, "runs.jsonl");
  const runtime = new CodexRuntime({
    command: FAKE,
    env: { FAKE_ARGS_OUT: argsOut, FAKE_STATE_DIR: dir },
    shellEnv: { PATH: process.env.PATH, HOME: process.env.HOME, GITHUB_TOKEN: "ghp_should_not_pass" },
  });
  const runs = (): Run[] => (existsSync(argsOut) ? readFileSync(argsOut, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Run) : []);
  return { runtime, runs };
}

const agent = (role: Role, extra: Partial<Agent> = {}): Agent =>
  ({ id: role === "worker" ? "ada" : role, name: "Ada", role, model: null, sessionId: null, costUsd: 0, turns: 0, ...extra }) as Agent;

function turn(role: Role, cwd: string, extra: Partial<Agent> = {}, signal = new AbortController().signal): TurnRequest {
  return { agent: agent(role, extra), prompt: "Build the dark mode toggle\nMore detail", brief: "You are Ada, a builder.", cwd, mcpUrl: "http://127.0.0.1:4747/mcp/ada", mcpToken: "tok-123", budgetUsd: 1, signal };
}

async function collect(events: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

const after = (argv: string[], flag: string) => argv.filter((_, i) => argv[i - 1] === flag);

describe.skipIf(process.platform === "win32")("CodexRuntime against a fake codex", () => {
  it("runs a builder's turn in its desk, sandboxed, with Cubicle's MCP server, and maps the events", async () => {
    const { runtime, runs } = setup();
    const events = await collect(runtime.runTurn(turn("worker", desk)));

    const [run] = runs();
    expect(run).toBeDefined();
    const { argv } = run!;
    // Desk as the working folder, both for the process and for Codex.
    expect(realpathSync(run!.cwd)).toBe(desk);
    expect(after(argv, "--cd")).toEqual([desk]);
    // Builders write in the desk, plus only the git folders a commit needs: never main's ref, hooks or config.
    expect(after(argv, "--sandbox")).toEqual(["workspace-write"]);
    const common = join(repo, ".git");
    expect(after(argv, "--add-dir").sort()).toEqual(
      [join(common, "worktrees", "ada"), join(common, "objects"), join(common, "refs", "heads", "feat"), join(common, "logs", "refs", "heads", "feat")].sort(),
    );
    expect(argv).toContain("sandbox_workspace_write.network_access=false");
    expect(argv).toContain('approval_policy="never"');
    expect(argv.join(" ")).not.toMatch(/danger-full-access|dangerously-bypass|hooks|\.git\/config/);
    // MCP: Cubicle's server by URL, its secret through an environment variable only.
    expect(argv).toContain('mcp_servers.cubicle.url="http://127.0.0.1:4747/mcp/ada"');
    expect(argv).toContain(`mcp_servers.cubicle.bearer_token_env_var="${MCP_TOKEN_ENV}"`);
    expect(argv.join(" ")).not.toContain("tok-123");
    expect(run!.mcpToken).toBe("tok-123");
    // The prompt on stdin, and no secrets from your shell.
    expect(argv.at(-1)).toBe("-");
    expect(argv).not.toContain("resume");
    expect(run!.prompt).toBe("Build the dark mode toggle\nMore detail");
    expect(run!.env.GITHUB_TOKEN).toBeUndefined();

    expect(events).toEqual([
      { type: "session", sessionId: "0199a213-81c0-7800-8aa1-bbab2a035a53" },
      { type: "thinking" },
      { type: "thinking" },
      { type: "tool", name: "Bash", summary: "Running npm test" },
      { type: "tool", name: "Bash", summary: "Running curl https://example.com" },
      { type: "tool_error", name: "Bash", message: "Exit code 6: curl: (6) Could not resolve host: example.com" },
      { type: "tool", name: "Edit", summary: "Editing src/app.ts" },
      { type: "tool", name: "mcp__cubicle__update_task", summary: "Updating the task" },
      { type: "text", text: "Handled: Build the dark mode toggle" },
      {
        type: "done",
        costUsd: null,
        sessionTotal: true,
        tokens: { input: 1200, cachedInput: 1000, output: 300, reasoningOutput: 100 },
        summary: "Handled: Build the dark mode toggle",
      },
    ]);
  });

  it("resumes the agent's session on its next turn, and Codex keeps counting the session's tokens", async () => {
    const { runtime, runs } = setup();
    const first = await collect(runtime.runTurn(turn("worker", desk)));
    const session = first.find((e) => e.type === "session");
    expect(session).toEqual({ type: "session", sessionId: "0199a213-81c0-7800-8aa1-bbab2a035a53" });
    const second = await collect(runtime.runTurn(turn("worker", desk, { sessionId: "0199a213-81c0-7800-8aa1-bbab2a035a53" })));

    const argv = runs()[1]!.argv;
    expect(argv.slice(argv.indexOf("resume"))).toEqual(["resume", "0199a213-81c0-7800-8aa1-bbab2a035a53", "-"]);
    expect(argv.indexOf("--sandbox")).toBeLessThan(argv.indexOf("resume"));
    expect(second.at(-1)).toMatchObject({ type: "done", sessionTotal: true, tokens: { input: 2400, output: 600 } });
  });

  it("keeps the lead read-only, with no writable git folders", async () => {
    const { runtime, runs } = setup();
    await collect(runtime.runTurn(turn("lead", repo)));
    const { argv, cwd } = runs()[0]!;
    expect(realpathSync(cwd)).toBe(repo);
    expect(after(argv, "--sandbox")).toEqual(["read-only"]);
    expect(argv).not.toContain("--add-dir");
  });

  it("finds the git folders a desk's commits need, and none outside a worktree", () => {
    expect(gitWriteDirs(desk)).toContain(join(repo, ".git", "objects"));
    expect(gitWriteDirs(desk)).not.toContain(join(repo, ".git", "refs"));
    expect(gitWriteDirs(repo)).toEqual([]); // .git is a folder: not a desk
    expect(gitWriteDirs(tmpdir())).toEqual([]);
  });

  it("reports a failed turn with Codex's reason", async () => {
    const r = new CodexRuntime({ command: FAKE, env: { FAKE_FAIL: "1" }, shellEnv: { PATH: process.env.PATH } });
    const events = await collect(r.runTurn(turn("worker", desk)));
    expect(events.filter((e) => e.type === "error")).toEqual([{ type: "error", message: "You've hit your usage limit. Try again later." }]);
    expect(events.at(-1)).toEqual({ type: "done", costUsd: null, sessionTotal: true, summary: null });
  });

  it("says plainly when codex isn't installed", async () => {
    const r = new CodexRuntime({ command: join(tmpdir(), "no-such-codex"), shellEnv: { PATH: process.env.PATH } });
    const events = await collect(r.runTurn(turn("worker", desk)));
    expect(events).toContainEqual({ type: "error", message: "Codex isn't installed or isn't on PATH." });
  });

  it("stops the turn when it's aborted", async () => {
    const controller = new AbortController();
    const r = new CodexRuntime({ command: FAKE, env: { FAKE_STEP_MS: "5000" }, shellEnv: { PATH: process.env.PATH } });
    const events: AgentEvent[] = [];
    for await (const e of r.runTurn(turn("worker", desk, {}, controller.signal))) {
      events.push(e);
      if (e.type === "tool") controller.abort(); // mid-command
    }
    expect(events).toContainEqual({ type: "error", message: "Stopped" });
    expect(events.some((e) => e.type === "text")).toBe(false); // codex was stopped before it could finish
  });
});

describe.skipIf(process.platform === "win32")("the app with \"runtime\": \"codex\"", () => {
  it("runs the lead with Codex, counts its session's tokens once, and shows its cost as unknown", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-codex-app-")));
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.email", "test@example.com");
    git(dir, "config", "user.name", "Test");
    writeFileSync(join(dir, "README.md"), "# test\n");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "First commit");
    const state = mkdtempSync(join(tmpdir(), "fake-codex-state-"));
    const argsOut = join(state, "runs.jsonl");

    const app = await createApp({
      config: configSchema.parse({ runtime: "codex", workers: 1, env: { FAKE_STATE_DIR: state, FAKE_ARGS_OUT: argsOut } }),
      repoDir: dir,
      demo: false,
      port: 0,
      webRoot: null,
      codexCommand: FAKE,
      prSyncMs: 60_000,
    });
    try {
      app.orchestrator.start();
      for (const ask of ["First request", "Second request"]) {
        app.tools.humanMessage(ask);
        await app.orchestrator.whenIdle();
      }
      const lead = app.store.lead();
      expect(lead.sessionId).toBe("0199a213-81c0-7800-8aa1-bbab2a035a53");
      // Two turns of 1200 input tokens each: the fake reported totals of 1200 and 2400. Adding those up would say 3600.
      expect(lead.tokens).toEqual({ input: 2400, cachedInput: 2000, output: 600, reasoningOutput: 200 });
      expect(lead.costUsd).toBe(0);
      expect(lead.costUnknown).toBe(true);
      expect(app.keepAgentsRunning()).toBe(false); // a Codex turn can't outlive Cubicle
      const runs = readFileSync(argsOut, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Run);
      expect(runs).toHaveLength(2);
      expect(runs[0]!.argv).toContain("read-only");
      // Codex has no Skill tool and no skill pack, so its brief mustn't tell the agent to load skills.
      expect(runs[0]!.argv.join("\n")).not.toMatch(/Skill tool|Your skills/);
      expect(runs[1]!.argv).toContain("resume");
      // The token is this agent's real MCP secret, so a real Codex could call Cubicle's tools.
      expect(runs[0]!.mcpToken).toBe(app.mcpToken(lead.id));
    } finally {
      await app.close();
    }
  }, 30_000);
});
