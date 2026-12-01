// What a real agent process sees of your shell: the runtime starts the runner,
// which starts a fake `claude` that writes out its environment.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/core/team.js";
import { ClaudeCodeRuntime } from "../../src/server/runtime/claude-code.js";

const FAKE = fileURLToPath(new URL("../fixtures/fake-claude.mjs", import.meta.url));
const ada = initialState("acme", 1, false).agents[1]!;

/** Runs one turn to the end. */
async function runTurn(runtime: ClaudeCodeRuntime): Promise<void> {
  const events = runtime.runTurn({
    agent: ada,
    prompt: "Show me your environment",
    brief: "",
    cwd: tmpdir(),
    mcpUrl: "http://127.0.0.1:1/mcp/ada",
    mcpToken: "t",
    budgetUsd: 1,
    signal: new AbortController().signal,
  });
  for await (const event of events) void event;
}

describe.skipIf(process.platform === "win32")("the environment an agent's process gets", () => {
  it("is your shell's minus secrets, plus what you configured and passed through", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cubicle-env-"));
    const out = join(dir, "env.json");
    const runtime = new ClaudeCodeRuntime({
      command: FAKE,
      runsDir: join(dir, "runs"),
      shellEnv: { ...process.env, GH_TOKEN: "ghp_secret", OPENAI_API_KEY: "sk-shell", NPM_TOKEN: "npm-secret", ANTHROPIC_API_KEY: "sk-ant" },
      passEnv: ["NPM_TOKEN"],
      env: { FAKE_ENV_OUT: out, OPENAI_API_KEY: "sk-for-tests", FAKE_STEP_MS: "0" },
    });
    await runTurn(runtime);
    const seen = JSON.parse(readFileSync(out, "utf8")) as Record<string, string>;
    expect(seen.GH_TOKEN).toBeUndefined();
    expect(seen.NPM_TOKEN).toBe("npm-secret"); // passEnv
    expect(seen.OPENAI_API_KEY).toBe("sk-for-tests"); // set in Settings: yours on purpose
    expect(seen.ANTHROPIC_API_KEY).toBe("sk-ant"); // Claude Code needs it to sign in
    expect(seen.PATH).toBe(process.env.PATH);
    expect(seen.CLAUDE_CODE_ENTRYPOINT).toBe("cubicle");
  });
});
