import { describe, expect, it } from "vitest";
import { formatChecks, nodeVersionOk, type Run, runChecks } from "../../src/server/doctor.js";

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
  "claude --version": "2.1.333 (Claude Code)",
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

  it("fails outside a repo and skips the repo-only checks", async () => {
    const checks = await runChecks("/tmp", machine({ "git --version": "git version 2", "claude --version": "2" }), "v22.17.0", LINUX);
    expect(checks.find((c) => c.name === "Repository")).toMatchObject({ ok: false });
    expect(checks.some((c) => c.name === "Base branch")).toBe(false);
    expect(checks.some((c) => c.name === "GitHub remote")).toBe(false); // there's no repo to have a remote
    expect(formatChecks(checks).ok).toBe(false);
  });
});
