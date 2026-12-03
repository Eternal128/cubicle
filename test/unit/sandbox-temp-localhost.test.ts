// Spec (task e249258f, criterion 3): the sandbox allows writes to the OS temp
// folder and local binding only, and still denies reading SECRET_FOLDERS.
import { tmpdir } from "node:os";
import { realpathSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agentSettings, SECRET_FOLDERS } from "../../src/server/runtime/claude-code.js";

type Sandbox = { network: Record<string, unknown>; filesystem: Record<string, unknown> };
const on = () => (JSON.parse(agentSettings({ enabled: true, allowedDomains: ["a.com"] })) as { sandbox: Sandbox }).sandbox;

describe("sandbox temp and localhost allowance", () => {
  it("allows local port binding", () => {
    expect(on().network.allowLocalBinding).toBe(true);
  });

  it("allows writes to the OS temp folder and its real path", () => {
    const allowWrite = (on().filesystem.allowWrite ?? []) as string[];
    expect(allowWrite).toContain(tmpdir());
    expect(allowWrite).toContain(realpathSync(tmpdir()));
  });

  it("allows writes only to temp, nothing else", () => {
    const allowed = new Set([tmpdir(), realpathSync(tmpdir())]);
    for (const p of (on().filesystem.allowWrite ?? []) as string[]) expect(allowed).toContain(p);
  });

  it("still denies reading every secret folder", () => {
    expect(on().filesystem.denyRead).toEqual(SECRET_FOLDERS);
  });
});
