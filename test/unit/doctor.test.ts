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
};

describe("cubicle doctor", () => {
  it("checks the Node version", () => {
    expect(nodeVersionOk("v22.12.0")).toBe(true);
    expect(nodeVersionOk("v24.1.0")).toBe(true);
    expect(nodeVersionOk("v22.11.9")).toBe(false);
    expect(nodeVersionOk("v20.19.0")).toBe(false);
  });

  it("passes on a ready machine", async () => {
    const checks = await runChecks("/repo", machine(READY), "v22.17.0");
    expect(checks.every((c) => c.ok)).toBe(true);
    expect(formatChecks(checks)).toMatchObject({ ok: true });
    expect(formatChecks(checks).text).toContain("Everything's ready.");
  });

  it("fails without Claude Code, and says how to fix it", async () => {
    const checks = await runChecks("/repo", machine({ ...READY, "claude --version": null }), "v22.17.0");
    const { text, ok } = formatChecks(checks);
    expect(ok).toBe(false);
    expect(text).toMatch(/✗ Claude Code\s+not found\n\s+→ Install Claude Code/);
  });

  it("only warns when GitHub isn't set up", async () => {
    const checks = await runChecks("/repo", machine({ ...READY, "gh auth status": null }), "v22.17.0");
    const { text, ok } = formatChecks(checks);
    expect(ok).toBe(true);
    expect(text).toContain("! GitHub CLI");
    expect(text).toContain("optional extras missing");
  });

  it("fails outside a repo and skips the repo-only checks", async () => {
    const checks = await runChecks("/tmp", machine({ "git --version": "git version 2", "claude --version": "2" }), "v22.17.0");
    expect(checks.find((c) => c.name === "Repository")).toMatchObject({ ok: false });
    expect(checks.some((c) => c.name === "Base branch")).toBe(false);
    expect(checks.some((c) => c.name === "GitHub remote")).toBe(false); // there's no repo to have a remote
    expect(formatChecks(checks).ok).toBe(false);
  });
});
