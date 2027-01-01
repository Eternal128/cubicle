import { describe, expect, it } from "vitest";
import { claudeVersionOk, formatChecks, MIN_CLAUDE_CODE, nodeVersionOk, type Run, runChecks, runWithin } from "../../src/server/doctor.js";
import { SDK_INSTALL, SDK_VERSION } from "../../src/server/runtime/agent-sdk.js";

/** A fake machine: commands map to output, or throw if missing. */
function machine(answers: Record<string, string | null>): Run {
  return async (cmd, args) => {
    const key = [cmd, ...args].join(" ");
    const answer = answers[key];
    if (answer === undefined || answer === null) throw new Error(`${key} failed`);
    return answer;
  };
}

const READY = {
  "git --version": "git version 2.55.0",
  "git rev-parse --show-toplevel": "/repo",
  "git rev-parse --abbrev-ref HEAD": "main",
  "claude --version": "2.1.334 (Claude Code)",
  "git remote get-url origin": "git@github.com:me/app.git",
  "gh auth status": "Logged in",
  "bwrap --version": "bubblewrap 0.11.0",
  "socat -V": "socat version 1.8",
};

/** Every check runs as if on Linux unless a test says otherwise, so the results don't depend on the machine running the tests. */
const LINUX = { platform: "linux" as const };

describe("cubicle doctor", () => {
  it("checks the Node version", () => {
    expect(nodeVersionOk("v22.12.0")).toBe(true);
    expect(nodeVersionOk("v24.1.0")).toBe(true);
    expect(nodeVersionOk("v22.11.9")).toBe(false);
    expect(nodeVersionOk("v20.19.0")).toBe(false);
  });

  it("passes on a ready machine", async () => {
    const checks = await runChecks("/repo", machine(READY), "v22.17.0", LINUX);
    expect(checks.every((c) => c.ok)).toBe(true);
    expect(formatChecks(checks)).toMatchObject({ ok: true });
    expect(formatChecks(checks).text).toContain("Everything's ready.");
  });

  it("fails without Claude Code, and says how to fix it", async () => {
    const checks = await runChecks("/repo", machine({ ...READY, "claude --version": null }), "v22.17.0", LINUX);
    const { text, ok } = formatChecks(checks);
    expect(ok).toBe(false);
    expect(text).toMatch(/✗ Claude Code\s+not found\n\s+→ Install Claude Code/);
  });

  it("refuses a Claude Code older than the one the desk walls were checked on", async () => {
    expect(claudeVersionOk(`${MIN_CLAUDE_CODE} (Claude Code)`)).toBe(true);
    for (const newer of ["2.1.335", "2.2.0", "3.0.0"]) expect(claudeVersionOk(newer), newer).toBe(true);
    for (const bad of ["2.1.333 (Claude Code)", "2.0.999", "1.9.999", "", "unknown"]) expect(claudeVersionOk(bad), bad).toBe(false);

    const checks = await runChecks("/repo", machine({ ...READY, "claude --version": "1.0.0 (Claude Code)" }), "v22.17.0", LINUX);
    const { text, ok } = formatChecks(checks);
    expect(ok).toBe(false);
    expect(text).toMatch(/✗ Claude Code\s+1\.0\.0 \(Claude Code\): Cubicle needs 2\.1\.334 or newer\n\s+→ Update Claude Code/);
  });

  it("ends a command that doesn't answer, and says so instead of 'not found'", async () => {
    const hangs = runWithin(100)(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], process.cwd());
    await expect(hangs).rejects.toMatchObject({ killed: true });

    const silent: Run = (cmd, args, cwd) =>
      cmd === "claude" || cmd === "gh" ? Promise.reject(Object.assign(new Error("ended"), { killed: true })) : machine(READY)(cmd, args, cwd);
    const { text } = formatChecks(await runChecks("/repo", silent, "v22.17.0", LINUX));
    expect(text).toMatch(/✗ Claude Code\s+didn't answer `claude --version`/);
    expect(text).toMatch(/! GitHub CLI\s+didn't answer `gh auth status`/);
  });

  it("only warns when GitHub isn't set up", async () => {
    const checks = await runChecks("/repo", machine({ ...READY, "gh auth status": null }), "v22.17.0", LINUX);
    const { text, ok } = formatChecks(checks);
    expect(ok).toBe(true);
    expect(text).toContain("! GitHub CLI");
    expect(text).toContain("optional extras missing");
  });

  it("checks the sandbox can run: built into macOS, bubblewrap and socat on Linux, not on Windows", async () => {
    const sandbox = async (answers: Record<string, string | null>, options: Parameters<typeof runChecks>[3]) =>
      (await runChecks("/repo", machine(answers), "v22.17.0", options)).find((c) => c.name === "Sandbox");
    expect(await sandbox({}, { platform: "darwin" })).toMatchObject({ ok: true, required: true });
    expect(await sandbox({ ...READY, "socat -V": null }, LINUX)).toMatchObject({
      ok: false,
      required: true,
      detail: "socat not installed",
      command: "sudo apt-get install -y bubblewrap socat",
    });
    expect(await sandbox({}, { platform: "win32" })).toMatchObject({ ok: false, required: true, fix: expect.stringMatching(/WSL2/) });
    // Turned off: Cubicle can start, but says what that means.
    const off = await runChecks("/repo", machine({ ...READY, "bwrap --version": null }), "v22.17.0", { ...LINUX, sandbox: false });
    expect(off.find((c) => c.name === "Sandbox")).toMatchObject({ ok: false, required: false, detail: expect.stringMatching(/full access/) });
    expect(formatChecks(off).ok).toBe(true);
  });

  describe("with the Codex runtime", () => {
    const CODEX = { ...READY, "claude --version": null, "codex --version": "codex-cli 0.173.0", "codex login status": "Logged in using ChatGPT" };
    const opts = (extra = {}) => ({ ...LINUX, runtime: "codex" as const, env: {}, ...extra });

    it("checks for codex on PATH and signed in, not Claude Code", async () => {
      const checks = await runChecks("/repo", machine(CODEX), "v22.17.0", opts());
      expect(checks.some((c) => c.name === "Claude Code")).toBe(false);
      expect(checks.find((c) => c.name === "Codex CLI")).toMatchObject({ ok: true, detail: expect.stringMatching(/0\.173\.0/) });
      expect(checks.find((c) => c.name === "Codex sign-in")).toMatchObject({ ok: true, detail: "signed in" });
      expect(formatChecks(checks).ok).toBe(true);
    });

    it("fails without codex, and says how to install it", async () => {
      const checks = await runChecks("/repo", machine({ ...CODEX, "codex --version": null }), "v22.17.0", opts());
      const { text, ok } = formatChecks(checks);
      expect(ok).toBe(false);
      expect(text).toMatch(/✗ Codex CLI\s+not found\n\s+→ Install the Codex CLI/);
      expect(checks.some((c) => c.name === "Codex sign-in")).toBe(false);
    });

    it("fails when not signed in, unless CODEX_API_KEY is set", async () => {
      const out = await runChecks("/repo", machine({ ...CODEX, "codex login status": null }), "v22.17.0", opts());
      expect(out.find((c) => c.name === "Codex sign-in")).toMatchObject({ ok: false, required: true, command: "codex login" });
      expect(formatChecks(out).ok).toBe(false);
      const key = await runChecks("/repo", machine({ ...CODEX, "codex login status": null }), "v22.17.0", opts({ env: { CODEX_API_KEY: "sk-test" } }));
      expect(key.find((c) => c.name === "Codex sign-in")).toMatchObject({ ok: true, detail: "CODEX_API_KEY is set" });
    });

    it("warns that dollar budgets can't stop a Codex agent, without blocking the start", async () => {
      const checks = await runChecks("/repo", machine(CODEX), "v22.17.0", opts());
      expect(checks.find((c) => c.name === "Budgets")).toMatchObject({ ok: false, required: false, detail: expect.stringMatching(/tokens, not dollars/) });
      expect(checks.find((c) => c.name === "Sandbox")).toMatchObject({ ok: true, detail: expect.stringMatching(/no network/) });
    });

    it("says when Cubicle can't sandbox its run of QA's tests, without blocking the start", async () => {
      const ready = await runChecks("/repo", machine(CODEX), "v22.17.0", opts());
      expect(ready.find((c) => c.name === "QA test runs")).toMatchObject({ ok: true });
      const checks = await runChecks("/repo", machine({ ...CODEX, "bwrap --version": null }), "v22.17.0", opts());
      expect(checks.find((c) => c.name === "QA test runs")).toMatchObject({ ok: false, required: false, detail: expect.stringMatching(/bubblewrap/) });
      expect(formatChecks(checks).ok).toBe(true);
    });
  });

  describe("with the Agent SDK runtime", () => {
    const SDK = { ...READY, "claude --version": null };
    const opts = (env: Record<string, string> = {}) => ({ ...LINUX, runtime: "agent-sdk" as const, env, sdkVersion: SDK_VERSION });

    it("needs an API key, not a Claude Code install", async () => {
      const checks = await runChecks("/repo", machine(SDK), "v22.17.0", opts({ ANTHROPIC_API_KEY: "sk-ant-test" }));
      expect(checks.some((c) => c.name === "Claude Code")).toBe(false);
      expect(checks.find((c) => c.name === "Anthropic API key")).toMatchObject({ ok: true, detail: "ANTHROPIC_API_KEY is set" });
      expect(checks.find((c) => c.name === "Sandbox")).toBeDefined();
      expect(formatChecks(checks).ok).toBe(true);
    });

    it("fails without the SDK or with another version of it, and gives the install command", async () => {
      for (const sdkVersion of [null, "0.3.100"]) {
        const checks = await runChecks("/repo", machine(SDK), "v22.17.0", { ...opts({ ANTHROPIC_API_KEY: "sk-ant-test" }), sdkVersion });
        expect(checks.find((c) => c.name === "Agent SDK")).toMatchObject({ ok: false, required: true, command: SDK_INSTALL });
        expect(formatChecks(checks).ok).toBe(false);
      }
    });

    it("fails without a key, and says where to get one", async () => {
      const checks = await runChecks("/repo", machine(SDK), "v22.17.0", opts());
      expect(checks.find((c) => c.name === "Anthropic API key")).toMatchObject({ ok: false, required: true, fix: expect.stringMatching(/platform\.claude\.com/) });
      expect(formatChecks(checks).ok).toBe(false);
    });
  });

  it("fails outside a repo and skips the repo-only checks", async () => {
    const checks = await runChecks("/tmp", machine({ "git --version": "git version 2", "claude --version": "2" }), "v22.17.0", LINUX);
    expect(checks.find((c) => c.name === "Repository")).toMatchObject({ ok: false });
    expect(checks.some((c) => c.name === "Base branch")).toBe(false);
    expect(checks.some((c) => c.name === "GitHub remote")).toBe(false); // there's no repo to have a remote
    expect(formatChecks(checks).ok).toBe(false);
  });
});
