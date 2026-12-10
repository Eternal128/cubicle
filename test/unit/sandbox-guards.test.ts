// Guards on the sandbox settings: nothing wider than the spec allows.
import { describe, expect, it } from "vitest";
import { agentSettings, SECRET_FOLDERS } from "../../src/server/runtime/claude-code.js";

type Sandbox = Record<string, unknown> & { network: Record<string, unknown>; filesystem: Record<string, unknown> };
const on = (domains: string[]) => (JSON.parse(agentSettings({ enabled: true, allowedDomains: domains })) as { sandbox: Sandbox }).sandbox;

describe("sandbox settings guards", () => {
  it("passes the network allow-list through unchanged", () => {
    expect(on(["registry.npmjs.org", "*.stripe.com"]).network.allowedDomains).toEqual(["registry.npmjs.org", "*.stripe.com"]);
    expect(on([]).network.allowedDomains).toEqual([]);
  });

  it("never allows unsandboxed commands or an exclusion list", () => {
    const s = on(["a.com"]);
    expect(s.allowUnsandboxedCommands).toBe(false);
    expect(s.failIfUnavailable).toBe(true);
    expect(s).not.toHaveProperty("excludedCommands");
  });

  it("never names 0.0.0.0, wildcard hosts or unix sockets", () => {
    const text = agentSettings({ enabled: true, allowedDomains: ["a.com"] });
    expect(text).not.toMatch(/0\.0\.0\.0|"\*"|allowUnixSockets|allowAllUnixSockets/);
  });

  it("still denies reading every secret folder", () => {
    expect(on([]).filesystem.denyRead).toEqual(SECRET_FOLDERS);
  });

  it("never allows writes to the home folder or root", () => {
    const allowWrite = (on([]).filesystem.allowWrite ?? []) as string[];
    for (const p of allowWrite) expect(["~", "/", "~/"]).not.toContain(p);
  });

  it("adds no sandbox section when the sandbox is off", () => {
    expect(JSON.parse(agentSettings({ enabled: false, allowedDomains: ["a.com"] }))).not.toHaveProperty("sandbox");
  });
});
