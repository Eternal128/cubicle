import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROFILE_TABLE, turnSpend } from "../../src/shared/cost-profiles.js";
import { configSchema } from "../../src/shared/schemas.js";
import { sendBacks } from "../../src/server/core/orchestrator.js";
import { makeChecker, makeWorker } from "../../src/server/core/team.js";
import { claudeArgs, detectFlags } from "../../src/server/runtime/claude-code.js";
import type { CodeReview, QaResult } from "../../src/shared/types.js";

const review = (changesAsked: number) => ({ changesAsked }) as CodeReview;
const qa = (passed: boolean) => ({ passed }) as QaResult;

describe("cost profiles", () => {
  it("default to economy in the config", () => {
    expect(configSchema.parse({}).costProfile).toBe("economy");
  });

  it("keep Opus for the lead, the last review and security, and give the bulk work to Sonnet", () => {
    const balanced = PROFILE_TABLE.balanced;
    expect([balanced.lead.model, balanced.reviewer.model, balanced.security.model]).toEqual(["opus", "opus", "opus"]);
    expect([balanced.worker.model, balanced.qa.model, balanced.accessibility.model, balanced.performance.model]).toEqual(["sonnet", "sonnet", "sonnet", "sonnet"]);
    expect(PROFILE_TABLE.economy.security.model).toBe("opus");
  });

  it("max passes no effort and leaves the model to the agent, the team or Claude Code, as before profiles", () => {
    expect(turnSpend({ role: "worker", profile: "max" })).toEqual({ model: null, effort: null });
    expect(turnSpend({ role: "worker", profile: "max", teamModel: "opus" })).toEqual({ model: "opus", effort: null });
    expect(turnSpend({ role: "worker" })).toEqual({ model: null, effort: null });
  });

  it("let a model set for the agent or the team win over the profile's, keeping its effort", () => {
    expect(turnSpend({ role: "worker", profile: "balanced" })).toEqual({ model: "sonnet", effort: "medium" });
    expect(turnSpend({ role: "worker", profile: "balanced", teamModel: "opus" })).toEqual({ model: "opus", effort: "medium" });
    expect(turnSpend({ role: "worker", profile: "balanced", agentModel: "haiku", teamModel: "opus" })).toEqual({ model: "haiku", effort: "medium" });
    expect(turnSpend({ role: "lead", profile: "balanced", agentModel: "  " })).toEqual({ model: "opus", effort: "high" });
  });

  it("raise a builder's effort each time its work is sent back, up to high", () => {
    const effort = (profile: "balanced" | "economy", n: number) => turnSpend({ role: "worker", profile, sendBacks: n }).effort;
    expect([0, 1, 2, 5].map((n) => effort("balanced", n))).toEqual(["medium", "high", "high", "high"]);
    expect([0, 1, 2, 5].map((n) => effort("economy", n))).toEqual(["low", "medium", "high", "high"]);
  });

  it("keep checkers at their own effort whatever the task's history", () => {
    expect(turnSpend({ role: "reviewer", profile: "balanced", sendBacks: 3 }).effort).toBe("medium");
    expect(turnSpend({ role: "security", profile: "balanced", sendBacks: 3 }).effort).toBe("high");
  });

  it("count a task's send-backs from its reviews and a standing QA failure", () => {
    expect(sendBacks({})).toBe(0);
    expect(sendBacks({ qa: qa(true) })).toBe(0);
    expect(sendBacks({ qa: qa(false) })).toBe(1);
    expect(sendBacks({ qa: qa(true), reviews: { review: review(2), security: review(1) } })).toBe(3);
  });

  it("count the human's comments and pull request review comments as a send-back while the builder is on them", () => {
    expect(sendBacks({ sentBack: "Your comments" })).toBe(1);
    expect(sendBacks({ sentBack: "Review feedback", reviews: { review: review(1) } })).toBe(2);
    expect(sendBacks({ sentBack: "Failing CI" })).toBe(0);
    expect(sendBacks({ sentBack: "Merge conflicts" })).toBe(0);
    expect(turnSpend({ role: "worker", profile: "economy", sendBacks: sendBacks({ sentBack: "Your comments" }) }).effort).toBe("medium");
  });
});

describe("the Claude Code command", () => {
  const ada = makeWorker({ name: "Ada", skill: "frontend", model: null });
  const turn = { agent: ada, brief: "", cwd: "/r", mcpUrl: "", budgetUsd: 1 };
  const flag = (args: string[], name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const all = { effort: true, excludeDynamic: true, pluginDir: true };

  it("passes the profile's model and effort", () => {
    const args = claudeArgs({ ...turn, spend: { model: "sonnet", effort: "medium" } }, "/tmp/m.json", { flags: all });
    expect(flag(args, "--model")).toBe("sonnet");
    expect(flag(args, "--effort")).toBe("medium");
    expect(args).toContain("--exclude-dynamic-system-prompt-sections");
  });

  it("leaves out flags the installed Claude Code doesn't have", () => {
    const args = claudeArgs({ ...turn, spend: { model: "sonnet", effort: "medium" } }, "/tmp/m.json", { flags: { effort: false, excludeDynamic: false, pluginDir: false } });
    expect(flag(args, "--model")).toBe("sonnet");
    expect(args).not.toContain("--effort");
    expect(args).not.toContain("--exclude-dynamic-system-prompt-sections");
  });

  it("works as before when no profile decides", () => {
    const reviewer = { ...makeChecker("reviewer", { name: "Edsger" }), model: "opus" };
    expect(flag(claudeArgs({ ...turn, agent: reviewer }, "/tmp/m.json", { model: "sonnet" }), "--model")).toBe("opus");
    expect(flag(claudeArgs(turn, "/tmp/m.json", { model: "sonnet" }), "--model")).toBe("sonnet");
    expect(claudeArgs(turn, "/tmp/m.json", { flags: all })).not.toContain("--effort");
  });

  it("finds the newer flags in claude --help, and assumes none when it can't run it", () => {
    const dir = mkdtempSync(join(tmpdir(), "cubicle-flags-"));
    const fake = join(dir, "claude");
    writeFileSync(fake, "#!/bin/sh\necho '  --effort <level>  Effort level'\necho '  --exclude-dynamic-system-prompt-sections'\necho '  --plugin-dir <path>'\n");
    chmodSync(fake, 0o755);
    expect(detectFlags(fake)).toEqual({ effort: true, excludeDynamic: true, pluginDir: true });
    const old = join(dir, "old-claude");
    writeFileSync(old, "#!/bin/sh\necho '  --model <model>'\n");
    chmodSync(old, 0o755);
    expect(detectFlags(old)).toEqual({ effort: false, excludeDynamic: false, pluginDir: false });
    expect(detectFlags(join(dir, "missing"))).toEqual({ effort: false, excludeDynamic: false, pluginDir: false });
  });
});
