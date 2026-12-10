// The sandbox Cubicle asks Claude Code for: what each agent's settings say,
// which websites count as allowed, and what a website entry may look like.
import { describe, expect, it } from "vitest";
import { homedir } from "node:os";
import { join } from "node:path";
import { agentSettings, claudeArgs, FILE_TOOL_WALLS, mcpConfig, repoPrivatePaths, SECRET_FOLDERS, SECRET_READS } from "../../src/server/runtime/claude-code.js";
import { sdkOptions } from "../../src/server/runtime/agent-sdk.js";
import { CHECKER_ROLES } from "../../src/shared/checkers.js";
import { allows } from "../../src/server/core/tool-host.js";
import { configSchema, DEFAULT_ALLOWED_DOMAINS, websiteDomain } from "../../src/shared/schemas.js";
import type { Agent, Role } from "../../src/shared/types.js";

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
      permissions: FILE_TOOL_WALLS,
      sandbox: {
        enabled: true,
        failIfUnavailable: true,
        allowUnsandboxedCommands: false,
        network: { allowedDomains: ["registry.npmjs.org"] },
        filesystem: { denyRead: SECRET_FOLDERS },
      },
    });
    expect(SECRET_FOLDERS).toEqual(expect.arrayContaining(["~/.ssh", "~/.aws", "~/.config/gh"]));
  });

  it("leaves Claude Code's sandbox out when it's turned off", () => {
    expect(JSON.parse(agentSettings({ enabled: false, allowedDomains: [] }))).not.toHaveProperty("sandbox");
    expect(JSON.parse(agentSettings())).not.toHaveProperty("sandbox");
  });

  it("keeps commands out of Cubicle's secrets, the runs' tokens and the repo's .env files", () => {
    const paths = repoPrivatePaths("/repo", ["src", ".env", ".env.local", ".envrc", "package.json"]);
    expect(paths).toEqual(["/repo/.cubicle/config.json", "/repo/.cubicle/secrets.json", "/repo/.cubicle/runs", "/repo/.env", "/repo/.env.local"]);
    const denied = JSON.parse(agentSettings({ enabled: true, allowedDomains: [] }, paths)).sandbox.filesystem.denyRead;
    expect(denied).toEqual(expect.arrayContaining([...SECRET_FOLDERS, ...paths]));
    expect(JSON.parse(agentSettings({ enabled: true, allowedDomains: [] })).sandbox.filesystem.denyRead).toEqual(SECRET_FOLDERS);
  });

  it("never lets commands open local ports", () => {
    const settings = agentSettings({ enabled: true, allowedDomains: [] });
    expect(settings).not.toMatch(/allowLocalBinding|0\.0\.0\.0|excludedCommands/);
  });

  it("adds no npm cache for MCP servers: they keep their own environment", () => {
    const servers = { docs: { command: "npx", args: ["docs"], env: { A: "1" }, for: ["worker" as const] } };
    expect(JSON.parse(mcpConfig({ ...turn, mcpToken: "t", agent: worker }, servers)).mcpServers.docs.env).toEqual({ A: "1" });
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

// The sandbox only limits shell commands. Claude Code's own file tools (Read,
// Edit, Write, Grep, Glob) run outside it, so these rules are what keep them in
// the agent's folder. A live run on Claude Code 2.1.334 showed a worker without
// them writing outside its desk and reading ~/.ssh. scripts/check-desk-walls.ts
// replays that against the real CLI.
describe("the desk walls for file tools", () => {
  const roles: Role[] = ["lead", "worker", ...CHECKER_ROLES];
  const denied = (args: string[]) => args.slice(args.indexOf("--disallowedTools") + 1, args.indexOf("--max-budget-usd"));
  const as = (role: Role) => ({ ...turn, agent: { ...worker, role } as Agent });

  it("blocks file-tool reads and writes outside the working folder, for every role", () => {
    expect(FILE_TOOL_WALLS).toEqual({ blockWritesOutsideWorkingDirectories: true, blockFileToolReadsOutsideWorkingDirectories: true });
    for (const role of roles) {
      expect(settingsArg(claudeArgs(as(role), "/tmp/mcp.json")).permissions, role).toEqual(FILE_TOOL_WALLS);
    }
  });

  it("keeps the walls with the sandbox turned off: they never depended on it", () => {
    expect(JSON.parse(agentSettings({ enabled: false, allowedDomains: [] })).permissions).toEqual(FILE_TOOL_WALLS);
    expect(JSON.parse(agentSettings()).permissions).toEqual(FILE_TOOL_WALLS);
  });

  it("denies every role's file tools the key folders, .env files and Cubicle's own folder", () => {
    expect(SECRET_READS).toEqual(expect.arrayContaining(["Read(~/.ssh/**)", "Read(~/.aws/**)", "Read(~/.netrc)", "Read(./.cubicle/**)", "Read(**/.env)", "Read(**/.env.*)"]));
    for (const folder of SECRET_FOLDERS) expect(SECRET_READS).toContain(`Read(${folder}/**)`);
    for (const role of roles) {
      expect(denied(claudeArgs(as(role), "/tmp/mcp.json")), role).toEqual(expect.arrayContaining(SECRET_READS));
    }
  });

  it("gives the Agent SDK runtime the same walls", () => {
    for (const role of roles) {
      const o = sdkOptions({ ...as(role), mcpToken: "t" }, {}, {}, null, new AbortController());
      expect(o.settings, role).toMatchObject({ permissions: FILE_TOOL_WALLS });
      expect(o.disallowedTools, role).toEqual(expect.arrayContaining(SECRET_READS));
    }
  });
});
