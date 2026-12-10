// Spec edge cases (task e249258f): the sandbox off, and no wider access.
import { describe, expect, it } from "vitest";
import { agentSettings } from "../../src/server/runtime/claude-code.js";

type Settings = { sandbox?: { allowUnsandboxedCommands: boolean; network: Record<string, unknown>; filesystem: Record<string, unknown> } };
const parse = (s: unknown) => JSON.parse(agentSettings(s as never)) as Settings;

describe("sandbox settings scope", () => {
  it("adds no write folder: not temp, where agents' skill packs are, nor home or root", () => {
    expect(parse({ enabled: true, allowedDomains: ["a.com"] }).sandbox!.filesystem).not.toHaveProperty("allowWrite");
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
