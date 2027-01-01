// How a Codex agent is started: the `codex exec` argv per role, the MCP
// config, and the environment. Flags and keys checked against
// github.com/openai/codex at rust-v0.173.0 (see docs/decisions/022-codex-runtime.md).
import { describe, expect, it } from "vitest";
import { codexArgs, codexEnv, codexModel, mcpOverrides, MCP_TOKEN_ENV, tomlString } from "../../src/server/runtime/codex.js";
import { configSchema } from "../../src/shared/schemas.js";
import type { Agent, Role } from "../../src/shared/types.js";

const agent = (role: Role, extra: Partial<Agent> = {}) => ({ id: role, name: role, role, model: null, sessionId: null, ...extra }) as Agent;
const request = (role: Role, extra: Partial<Agent> = {}) => ({ agent: agent(role, extra), brief: "You are Ada.\nWork in your desk.", cwd: "/repo/.cubicle/desks/ada" });

/** The value of each `-c key=value`, by key. */
function overrides(args: string[]): Map<string, string> {
  const map = new Map<string, string>();
  args.forEach((a, i) => {
    if (args[i - 1] !== "-c") return;
    const eq = a.indexOf("=");
    map.set(a.slice(0, eq), a.slice(eq + 1));
  });
  return map;
}

describe("codexArgs", () => {
  it("runs a builder in its desk, sandboxed to write there, with no network and no approvals", () => {
    const args = codexArgs(request("worker"), [], {}, ["/repo/.git/worktrees/ada", "/repo/.git/objects"]);
    expect(args.slice(0, 2)).toEqual(["exec", "--json"]);
    expect(args.at(-1)).toBe("-"); // the prompt comes on stdin
    expect(args[args.indexOf("--cd") + 1]).toBe("/repo/.cubicle/desks/ada");
    expect(args[args.indexOf("--sandbox") + 1]).toBe("workspace-write");
    expect(args.filter((_, i) => args[i - 1] === "--add-dir")).toEqual(["/repo/.git/worktrees/ada", "/repo/.git/objects"]);
    const c = overrides(args);
    expect(c.get("approval_policy")).toBe('"never"');
    expect(c.get("sandbox_workspace_write.network_access")).toBe("false");
    expect(c.get("web_search")).toBe('"disabled"');
    expect(c.get("shell_environment_policy.ignore_default_excludes")).toBe("false");
    expect(c.get("developer_instructions")).toBe(JSON.stringify("You are Ada.\nWork in your desk."));
    expect(args).toContain("--ignore-user-config");
    expect(args).toContain("--ignore-rules");
  });

  it("gives QA a builder's sandbox (it writes tests)", () => {
    const args = codexArgs(request("qa"), [], {}, ["/repo/.git/objects"]);
    expect(args[args.indexOf("--sandbox") + 1]).toBe("workspace-write");
  });

  it.each(["lead", "reviewer", "security"] as const)("keeps the %s read-only, with no extra writable folders", (role) => {
    const args = codexArgs(request(role), [], {}, ["/repo/.git/objects"]);
    expect(args[args.indexOf("--sandbox") + 1]).toBe("read-only");
    expect(args).not.toContain("--add-dir");
    expect(overrides(args).has("sandbox_workspace_write.network_access")).toBe(false);
  });

  it("never turns the sandbox off, for any role", () => {
    for (const role of ["lead", "worker", "qa", "reviewer"] as const) {
      const args = codexArgs(request(role), [], {}, []).join(" ");
      expect(args).not.toMatch(/danger-full-access|dangerously-bypass|--yolo|--full-auto|network_access=true|--trust/);
    }
  });

  it("resumes the agent's session, with the options before `resume` and the prompt after", () => {
    const args = codexArgs(request("worker", { sessionId: "0199a213-81c0-7800-8aa1-bbab2a035a53" }), ["-c", "x=1"], {}, []);
    const at = args.indexOf("resume");
    expect(args.slice(at)).toEqual(["resume", "0199a213-81c0-7800-8aa1-bbab2a035a53", "-"]);
    expect(args.indexOf("--sandbox")).toBeLessThan(at);
    expect(args.indexOf("--cd")).toBeLessThan(at);
    expect(args.indexOf("x=1")).toBeLessThan(at);
  });

  it("starts a new session when the agent has none", () => {
    expect(codexArgs(request("worker"), [], {}, [])).not.toContain("resume");
  });

  it("passes a Codex model, the agent's own first", () => {
    expect(codexArgs(request("worker", { model: "gpt-5-codex" }), [], { model: "o4-mini" })).toEqual(expect.arrayContaining(["--model", "gpt-5-codex"]));
    expect(codexArgs(request("worker"), [], { model: "o4-mini" })).toEqual(expect.arrayContaining(["--model", "o4-mini"]));
  });
});

describe("codexModel", () => {
  it("ignores Claude's model names, which Codex would refuse", () => {
    expect(codexModel("sonnet")).toBeNull();
    expect(codexModel("Opus", "haiku")).toBeNull();
    expect(codexModel("claude-sonnet-4-5")).toBeNull();
    expect(codexModel(null, undefined, "")).toBeNull();
    expect(codexModel(null, "gpt-5-codex")).toBe("gpt-5-codex");
  });
});

describe("mcpOverrides", () => {
  const base = { mcpUrl: "http://127.0.0.1:4747/mcp/ada", mcpToken: "s3cret-token", agent: { role: "worker" as Role } };

  it("points Codex at Cubicle's server, with the secret in an environment variable, never in the argv", () => {
    const { args, env } = mcpOverrides(base);
    const c = overrides(args);
    expect(c.get("mcp_servers.cubicle.url")).toBe('"http://127.0.0.1:4747/mcp/ada"');
    expect(c.get("mcp_servers.cubicle.bearer_token_env_var")).toBe(`"${MCP_TOKEN_ENV}"`);
    expect(c.get("mcp_servers.cubicle.required")).toBe("true");
    expect(c.get("mcp_servers.cubicle.default_tools_approval_mode")).toBe('"approve"');
    expect(env).toEqual({ [MCP_TOKEN_ENV]: "s3cret-token" });
    expect(args.join(" ")).not.toContain("s3cret-token");
  });

  it("adds the role's extra servers, keeping their secrets out of the argv too", () => {
    const { mcpServers } = configSchema.parse({
      mcpServers: {
        docs: { url: "https://docs.example.com/mcp", headers: { Authorization: "Bearer docs-secret" }, for: ["worker"] },
        db: { command: "db-mcp", args: ["--ro"], env: { DB_PASSWORD: "pw-secret" }, for: ["worker"] },
        planner: { url: "https://plan.example.com/mcp", for: ["lead"] },
      },
    });
    const worker = mcpOverrides(base, mcpServers);
    const c = overrides(worker.args);
    expect(c.get("mcp_servers.docs.url")).toBe('"https://docs.example.com/mcp"');
    expect(c.get("mcp_servers.docs.env_http_headers")).toBe('{ "Authorization" = "CUBICLE_MCP_DOCS_0_TOKEN" }');
    expect(c.get("mcp_servers.db.command")).toBe('"db-mcp"');
    expect(c.get("mcp_servers.db.args")).toBe('["--ro"]');
    expect(c.get("mcp_servers.db.env_vars")).toBe('["DB_PASSWORD"]');
    expect(c.has("mcp_servers.planner.url")).toBe(false); // the lead's, not a worker's
    expect(worker.env).toMatchObject({ CUBICLE_MCP_DOCS_0_TOKEN: "Bearer docs-secret", DB_PASSWORD: "pw-secret" });
    expect(worker.args.join(" ")).not.toMatch(/docs-secret|pw-secret/);

    const lead = overrides(mcpOverrides({ ...base, agent: { role: "lead" } }, mcpServers).args);
    expect(lead.has("mcp_servers.planner.url")).toBe(true);
    expect(lead.has("mcp_servers.docs.url")).toBe(false);
  });
});

describe("extra servers' secrets and the agent's commands", () => {
  const base = { mcpUrl: "http://127.0.0.1:4747/mcp/ada", mcpToken: "t", agent: { role: "worker" as Role } };

  it("names header variables so Codex's default filter hides them from commands", () => {
    const { mcpServers } = configSchema.parse({ mcpServers: { github: { url: "https://x.example.com/mcp", headers: { Authorization: "Bearer a", "X-Team": "b" }, for: ["worker"] } } });
    const { env } = mcpOverrides(base, mcpServers);
    // Codex drops names with KEY, SECRET or TOKEN in them (ignore_default_excludes=false).
    for (const name of Object.keys(env)) expect(name).toMatch(/KEY|SECRET|TOKEN/);
    expect(Object.values(env)).toEqual(expect.arrayContaining(["Bearer a", "b"]));
  });

  it("excludes a server's own variables by name, but not what you set for the agents", () => {
    const { mcpServers } = configSchema.parse({
      mcpServers: { db: { command: "db-mcp", env: { DATABASE_URL: "postgres://u:p@h/db", REGION: "eu" }, for: ["worker"] } },
    });
    const exclude = mcpOverrides(base, mcpServers, { REGION: "us" }).args.find((a) => a.startsWith("shell_environment_policy.exclude="));
    expect(exclude).toBe('shell_environment_policy.exclude=["DATABASE_URL"]');
    expect(mcpOverrides(base).args.join(" ")).not.toContain("shell_environment_policy.exclude");
  });
});

describe("tomlString", () => {
  it("writes a TOML basic string", () => {
    expect(tomlString('say "hi"\n\tnow')).toBe('"say \\"hi\\"\\n\\tnow"');
    expect(tomlString("del\x7f")).toBe('"del\\u007f"');
  });
});

describe("codexEnv", () => {
  it("keeps CODEX_API_KEY and drops Claude's variables and other secrets", () => {
    const env = codexEnv(
      { PATH: "/bin", CODEX_API_KEY: "ck", ANTHROPIC_API_KEY: "ak", CLAUDE_CODE_USE_BEDROCK: "1", AWS_SECRET_ACCESS_KEY: "aws", GITHUB_TOKEN: "gh" },
      [],
      { FOO: "bar" },
      { [MCP_TOKEN_ENV]: "t" },
    );
    expect(env).toEqual({ PATH: "/bin", CODEX_API_KEY: "ck", FOO: "bar", [MCP_TOKEN_ENV]: "t" });
  });

  it("passes what passEnv names, even Claude's", () => {
    expect(codexEnv({ ANTHROPIC_API_KEY: "ak", OPENAI_API_KEY: "ok" }, ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"])).toEqual({ ANTHROPIC_API_KEY: "ak", OPENAI_API_KEY: "ok" });
  });
});
