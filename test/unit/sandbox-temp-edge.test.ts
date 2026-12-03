// Spec edge cases (task e249258f): TMPDIR from the shell, sandbox off, no wider access.
import { mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentSettings, tempWriteFolders } from "../../src/server/runtime/claude-code.js";

type Settings = { sandbox?: { allowUnsandboxedCommands: boolean; network: Record<string, unknown>; filesystem: Record<string, unknown> } };
const parse = (s: unknown) => JSON.parse(agentSettings(s as never)) as Settings;

afterEach(() => vi.unstubAllEnvs());

describe("temp write folders", () => {
  it("lists both the link and the real path when TMPDIR is a symlink", () => {
    const real = realpathSync(mkdtempSync(join(tmpdir(), "real-")));
    const link = join(realpathSync(tmpdir()), `link-${Date.now()}`);
    symlinkSync(real, link);
    vi.stubEnv("TMPDIR", link);
    expect(tempWriteFolders().sort()).toEqual([link, real].sort());
  });

  it("follows a TMPDIR set by the shell", () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "custom-")));
    vi.stubEnv("TMPDIR", dir);
    expect(tempWriteFolders()).toEqual([dir]);
  });

  it("does not throw when the temp folder does not exist", () => {
    vi.stubEnv("TMPDIR", "/nonexistent-cubicle-tmp");
    expect(tempWriteFolders()).toEqual(["/nonexistent-cubicle-tmp"]);
  });
});

describe("sandbox settings scope", () => {
  it("never allows the home folder or root for writes", () => {
    const w = parse({ enabled: true, allowedDomains: ["a.com"] }).sandbox!.filesystem.allowWrite as string[];
    for (const p of w) expect(["/", process.env.HOME]).not.toContain(p);
  });

  it("keeps the network allow-list and never allows unsandboxed commands", () => {
    const sb = parse({ enabled: true, allowedDomains: ["a.com", "b.org"] }).sandbox!;
    expect(sb.allowUnsandboxedCommands).toBe(false);
    expect(sb.network.allowedDomains).toEqual(["a.com", "b.org"]);
    expect(JSON.stringify(sb)).not.toContain("0.0.0.0");
  });

  it("adds no sandbox section when the sandbox is off", () => {
    expect(parse({ enabled: false, allowedDomains: [] }).sandbox).toBeUndefined();
  });
});
