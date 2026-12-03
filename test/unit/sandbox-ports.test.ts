// Locks in the owner's decision (ADR 020): commands can't open local ports while
// Cubicle's local API has no login. Claude Code's only switch for ports,
// allowLocalBinding, also allows 0.0.0.0 and every loopback service.
import { describe, expect, it } from "vitest";
import { agentSettings, claudeArgs, tempWriteFolders } from "../../src/server/runtime/claude-code.js";
import type { Agent } from "../../src/shared/types.js";

const on = { enabled: true, allowedDomains: ["registry.npmjs.org"] };
const sandbox = () => (JSON.parse(agentSettings(on)) as { sandbox: { network: Record<string, unknown>; filesystem: Record<string, unknown> } }).sandbox;

describe("local ports stay blocked in the sandbox", () => {
  it("sets no local-binding option, and the network section holds only the allow-list", () => {
    expect(Object.keys(sandbox().network)).toEqual(["allowedDomains"]);
  });

  it("allows writes to the OS temp folder only, and no other write folder", () => {
    expect(sandbox().filesystem.allowWrite).toEqual(tempWriteFolders());
  });

  it("gives the Agent SDK runtime and claude CLI the same settings", () => {
    const worker = { id: "ada", name: "Ada", role: "worker" } as Agent;
    const turn = { agent: worker, brief: "b", cwd: "/desk", mcpUrl: "http://127.0.0.1:1/mcp/ada", budgetUsd: 1 };
    const args = claudeArgs(turn, "/tmp/mcp.json", { sandbox: on });
    expect(JSON.parse(args[args.indexOf("--settings") + 1]!)).toEqual(JSON.parse(agentSettings(on)));
  });
});
