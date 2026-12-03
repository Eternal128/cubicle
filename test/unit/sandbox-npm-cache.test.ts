// Edge cases for the sandbox's npm cache move and the MCP server env.
import { describe, expect, it } from "vitest";
import { hostNpmCache, mcpConfig, sandboxEnv } from "../../src/server/runtime/claude-code.js";

const on = { enabled: true, allowedDomains: [] as string[] };
const worker = { role: "worker" as const };
const base = { mcpUrl: "http://127.0.0.1:1/mcp/ada", mcpToken: "t", agent: worker };

describe("sandboxEnv", () => {
  it("treats a lower-case npm_config_cache you set as your choice", () => {
    const chosen = { npm_config_cache: "/mine" };
    expect(sandboxEnv("ada", { sandbox: on, env: chosen })).toEqual(chosen);
  });

  it("does not change the env object it was given", () => {
    const env = { A: "1" };
    sandboxEnv("ada", { sandbox: on, env });
    expect(env).toEqual({ A: "1" });
  });

  it("gives each agent its own folder under /tmp/claude", () => {
    const a = sandboxEnv("ada", { sandbox: on }).npm_config_cache;
    const b = sandboxEnv("linus", { sandbox: on }).npm_config_cache;
    expect(a).not.toBe(b);
    expect(a?.startsWith("/tmp/claude/")).toBe(true);
  });
});

describe("hostNpmCache", () => {
  it("reads the upper-case NPM_CONFIG_CACHE from the shell", () => {
    expect(hostNpmCache(on, { NPM_CONFIG_CACHE: "/up" })).toBe("/up");
  });

  it("is undefined when the sandbox is disabled", () => {
    expect(hostNpmCache({ enabled: false, allowedDomains: [] }, { npm_config_cache: "/x" })).toBeUndefined();
  });
});

describe("mcpConfig npm cache", () => {
  const servers = { docs: { command: "npx", args: ["d"], env: { npm_config_cache: "/server-own" }, for: ["worker" as const] } };

  it("lets a server's own npm_config_cache win", () => {
    const env = JSON.parse(mcpConfig(base, servers, "/host")).mcpServers.docs.env;
    expect(env.npm_config_cache).toBe("/server-own");
  });

  it("adds no cache variable when none is given", () => {
    const plain = { docs: { command: "npx", args: ["d"], env: {}, for: ["worker" as const] } };
    expect(JSON.parse(mcpConfig(base, plain)).mcpServers.docs.env).toEqual({});
  });

  it("leaves http servers without the cache variable", () => {
    const http = { web: { url: "http://example.com/mcp", headers: {}, for: ["worker" as const] } };
    expect(JSON.parse(mcpConfig(base, http, "/host")).mcpServers.web).not.toHaveProperty("env");
  });
});
