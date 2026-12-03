// The sandbox Cubicle asks Claude Code for: what each agent's settings say,
// which websites count as allowed, and what a website entry may look like.
import { describe, expect, it } from "vitest";
import { homedir } from "node:os";
import { join } from "node:path";
import { agentSettings, claudeArgs, hostNpmCache, mcpConfig, sandboxEnv, SECRET_FOLDERS, tempWriteFolders } from "../../src/server/runtime/claude-code.js";
import { allows } from "../../src/server/core/tool-host.js";
import { configSchema, DEFAULT_ALLOWED_DOMAINS, websiteDomain } from "../../src/shared/schemas.js";
import type { Agent } from "../../src/shared/types.js";

const settingsArg = (args: string[]) => JSON.parse(args[args.indexOf("--settings") + 1]!) as Record<string, unknown>;
const worker = { id: "ada", name: "Ada", role: "worker" } as Agent;
const turn = { agent: worker, brief: "b", cwd: "/desk", mcpUrl: "http://127.0.0.1:1/mcp/ada", budgetUsd: 1 };

describe("the sandbox", () => {
  it("is on by default, with the package registries allowed", () => {
    expect(configSchema.parse({}).sandbox).toEqual({ enabled: true, allowedDomains: DEFAULT_ALLOWED_DOMAINS });
  });

  it("fails closed: no running unsandboxed, no retrying outside it, no reading key folders", () => {
    const settings = settingsArg(claudeArgs(turn, "/tmp/mcp.json", { sandbox: { enabled: true, allowedDomains: ["registry.npmjs.org"] } }));
    expect(settings).toEqual({
      includeCoAuthoredBy: false,
      attribution: { commit: "", pr: "" },
      sandbox: {
        enabled: true,
        failIfUnavailable: true,
        allowUnsandboxedCommands: false,
        network: { allowedDomains: ["registry.npmjs.org"] },
        filesystem: { denyRead: SECRET_FOLDERS, allowWrite: tempWriteFolders() },
      },
    });
    expect(SECRET_FOLDERS).toEqual(expect.arrayContaining(["~/.ssh", "~/.aws", "~/.config/gh"]));
  });

  it("leaves Claude Code's sandbox out when it's turned off", () => {
    expect(JSON.parse(agentSettings({ enabled: false, allowedDomains: [] }))).not.toHaveProperty("sandbox");
    expect(JSON.parse(agentSettings())).not.toHaveProperty("sandbox");
  });

  it("never lets commands open local ports", () => {
    const settings = agentSettings({ enabled: true, allowedDomains: [] });
    expect(settings).not.toMatch(/allowLocalBinding|0\.0\.0\.0|excludedCommands/);
  });

  it("points npm's cache at the sandbox's temp folder, one per agent", () => {
    const on = { enabled: true, allowedDomains: [] };
    expect(sandboxEnv("ada", { sandbox: on })).toEqual({ npm_config_cache: "/tmp/claude/npm-cache-ada" });
    expect(sandboxEnv("linus", { sandbox: on, env: { A: "1" } })).toEqual({ A: "1", npm_config_cache: "/tmp/claude/npm-cache-linus" });
  });

  it("leaves npm's cache alone with the sandbox off, or when you chose one", () => {
    expect(sandboxEnv("ada", {})).toEqual({});
    expect(sandboxEnv("ada", { sandbox: { enabled: false, allowedDomains: [] }, env: { A: "1" } })).toEqual({ A: "1" });
    const chosen = { NPM_CONFIG_CACHE: "/my/cache" };
    expect(sandboxEnv("ada", { sandbox: { enabled: true, allowedDomains: [] }, env: chosen })).toEqual(chosen);
  });

  it("keeps MCP servers, which run outside the sandbox, off the cache agents can write", () => {
    const servers = { docs: { command: "npx", args: ["docs"], env: {}, for: ["worker" as const] } };
    const config = (shellEnv: Record<string, string>) =>
      JSON.parse(mcpConfig({ ...turn, mcpToken: "t", agent: worker }, servers, hostNpmCache({ enabled: true, allowedDomains: [] }, shellEnv))).mcpServers.docs.env;
    expect(config({ npm_config_cache: "/home/me/.npm" })).toEqual({ npm_config_cache: "/home/me/.npm" });
    expect(config({}).npm_config_cache).toBe(join(homedir(), ".npm"));
    expect(hostNpmCache(undefined, {})).toBeUndefined();
  });

  it("matches sites exactly, or by a *. entry for subdomains", () => {
    const list = ["registry.npmjs.org", "*.stripe.com"];
    expect(allows(list, "registry.npmjs.org")).toBe(true);
    expect(allows(list, "api.stripe.com")).toBe(true);
    expect(allows(list, "stripe.com")).toBe(false); // *. covers subdomains only, as in Claude Code
    expect(allows(list, "evilstripe.com")).toBe(false);
    expect(allows(list, "npmjs.org")).toBe(false);
  });

  it("takes plain domains, and never everything at once", () => {
    expect(websiteDomain.parse(" API.Example.com ")).toBe("api.example.com");
    expect(websiteDomain.parse("*.example.com")).toBe("*.example.com");
    for (const bad of ["*", "https://example.com", "example", "*.com.", "example.com/path", "localhost"]) {
      expect(websiteDomain.safeParse(bad).success, bad).toBe(false);
    }
  });
});
