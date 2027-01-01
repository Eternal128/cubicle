// The Agent SDK runtime with a fake query(): the options it gives the SDK
// (the same rules the CLI gets), the events that come out of the SDK's
// messages, and what happens when the SDK fails or the turn is stopped.
// No real SDK, no network.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { AgentSdkRuntime, installedSdkVersion, loadQuery, SDK_VERSION, sdkOptions, type QueryFn } from "../../src/server/runtime/agent-sdk.js";
import type { AgentEvent, TurnRequest } from "../../src/server/runtime/types.js";
import type { Agent, Role } from "../../src/shared/types.js";

const agent = (role: Role, extra: Partial<Agent> = {}): Agent =>
  ({ id: role === "worker" ? "ada" : role, name: "Ada", role, model: null, sessionId: null, costUsd: 0, turns: 0, ...extra }) as Agent;

function turn(role: Role, extra: Partial<Agent> = {}, signal = new AbortController().signal): TurnRequest {
  return { agent: agent(role, extra), prompt: "Build the dark mode toggle", brief: "You are Ada, a builder.", cwd: "/repo/.cubicle/desks/ada", mcpUrl: "http://127.0.0.1:4747/mcp/ada", mcpToken: "tok-123", budgetUsd: 2, signal };
}

async function collect(events: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

// The SDK's messages are the CLI's stream-json lines; these are the fields the parser reads.
const msg = (m: Record<string, unknown>) => m as unknown as SDKMessage;
const SESSION = "5f1c2a0e-0000-4000-8000-000000000001";
const happyTurn = [
  msg({ type: "system", subtype: "init", session_id: SESSION }),
  msg({ type: "assistant", message: { content: [{ type: "text", text: "Adding the toggle." }, { type: "tool_use", id: "t1", name: "Edit", input: { file_path: "/repo/.cubicle/desks/ada/src/app.ts" } }] } }),
  msg({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "File has not been read yet" }] } }),
  msg({ type: "result", subtype: "success", total_cost_usd: 0.42, result: "Toggle added.", session_id: SESSION }),
];

function fake(messages: SDKMessage[] | (() => AsyncIterable<SDKMessage>)) {
  const calls: { prompt: string; options: Options }[] = [];
  const query: QueryFn = (params) => {
    calls.push(params);
    if (typeof messages === "function") return messages();
    return (async function* () {
      yield* messages;
    })();
  };
  return { query, calls };
}

describe("sdkOptions", () => {
  const env = { PATH: "/usr/bin", ANTHROPIC_API_KEY: "sk-ant-test" };

  it("gives a builder the CLI's rules: edits accepted, worker tools, the sandbox and the turn's budget", () => {
    const o = sdkOptions(turn("worker"), { sandbox: { enabled: true, allowedDomains: ["registry.npmjs.org"] } }, env, null, new AbortController());
    expect(o.cwd).toBe("/repo/.cubicle/desks/ada");
    expect(o.permissionMode).toBe("acceptEdits");
    expect(o.allowedTools).toContain("Edit");
    expect(o.allowedTools).toContain("mcp__cubicle");
    expect(o.disallowedTools).toContain("Bash(git push:*)");
    expect(o.disallowedTools).toContain("Edit(**/.claude/**)");
    expect(o.maxBudgetUsd).toBe(2);
    expect(o.strictMcpConfig).toBe(true);
    expect(o.systemPrompt).toEqual({ type: "preset", preset: "claude_code", append: "You are Ada, a builder.", excludeDynamicSections: true });
    expect(o.settings).toMatchObject({ includeCoAuthoredBy: false, sandbox: { enabled: true, failIfUnavailable: true, network: { allowedDomains: ["registry.npmjs.org"] } } });
    expect(o.env).toBe(env);
    expect(o.resume).toBeUndefined();
  });

  it("puts the MCP secret in a header, never in the prompt", () => {
    const o = sdkOptions(turn("worker"), {}, env, null, new AbortController());
    expect(o.mcpServers).toEqual({ cubicle: { type: "http", url: "http://127.0.0.1:4747/mcp/ada", headers: { Authorization: "Bearer tok-123" } } });
  });

  it("keeps the lead read-only and the auditors away from the branch's own settings", () => {
    const lead = sdkOptions(turn("lead"), {}, env, null, new AbortController());
    expect(lead.permissionMode).toBe("default");
    expect(lead.disallowedTools).toEqual(expect.arrayContaining(["Edit", "Write", "Bash"]));
    expect(lead.settingSources).toEqual(["user", "project", "local"]);
    const reviewer = sdkOptions(turn("reviewer"), {}, env, null, new AbortController());
    expect(reviewer.settingSources).toEqual(["user"]);
  });

  it("resumes the agent's session, and uses the cost profile's model and effort", () => {
    const request = { ...turn("worker", { sessionId: SESSION }), spend: { model: "sonnet", effort: "medium" as const } };
    const o = sdkOptions(request, { model: "opus" }, env, "/packs/ada", new AbortController());
    expect(o.resume).toBe(SESSION);
    expect(o.model).toBe("sonnet");
    expect(o.effort).toBe("medium");
    expect(o.plugins).toEqual([{ type: "local", path: "/packs/ada" }]);
    expect(o.additionalDirectories).toEqual(["/packs/ada"]);
    expect(o.allowedTools).toContain("Read(//packs/ada/**)");
    expect(o.disallowedTools).toContain("Edit(//packs/ada/**)");
  });
});

describe("AgentSdkRuntime", () => {
  const shellEnv = { PATH: "/usr/bin", ANTHROPIC_API_KEY: "sk-ant-test", GH_TOKEN: "ghp_secret" };

  it("turns the SDK's messages into Cubicle's events", async () => {
    const { query, calls } = fake(happyTurn);
    const runtime = new AgentSdkRuntime({ query, shellEnv, skillsSource: "/nowhere" });
    const events = await collect(runtime.runTurn(turn("worker")));
    expect(events).toEqual([
      { type: "session", sessionId: SESSION },
      { type: "text", text: "Adding the toggle." },
      { type: "tool", name: "Edit", summary: "Editing src/app.ts" },
      { type: "tool_error", name: "Edit", message: "File has not been read yet" },
      { type: "done", costUsd: 0.42, sessionTotal: true, summary: "Toggle added." },
    ]);
    expect(calls[0]!.prompt).toBe("Build the dark mode toggle");
  });

  it("passes the API key on but holds back the shell's other secrets", async () => {
    const { query, calls } = fake(happyTurn);
    await collect(new AgentSdkRuntime({ query, shellEnv, skillsSource: "/nowhere" }).runTurn(turn("worker")));
    expect(calls[0]!.options.env).toMatchObject({ ANTHROPIC_API_KEY: "sk-ant-test" });
    expect(calls[0]!.options.env).not.toHaveProperty("GH_TOKEN");
  });

  it("inside a Claude Code session, drops the parent's gateway and sign-in so the API key pays", async () => {
    const { query, calls } = fake(happyTurn);
    const parent = {
      ...shellEnv,
      CLAUDECODE: "1",
      CLAUDE_CODE_ENTRYPOINT: "claude-desktop",
      ANTHROPIC_BASE_URL: "http://127.0.0.1:9999/gateway",
      CLAUDE_CODE_ORGANIZATION_UUID: "org",
      CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH: "1",
      CLAUDE_CODE_MESSAGING_TOKEN: "t",
    };
    await collect(new AgentSdkRuntime({ query, shellEnv: parent, skillsSource: "/nowhere" }).runTurn(turn("worker")));
    const env = calls[0]!.options.env!;
    expect(env.ANTHROPIC_API_KEY).toBe("sk-ant-test");
    for (const name of ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_ORGANIZATION_UUID", "CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH", "CLAUDE_CODE_MESSAGING_TOKEN"]) {
      expect(env).not.toHaveProperty(name);
    }
  });

  it("keeps a gateway you set yourself, inside Claude Code or not", async () => {
    const { query, calls } = fake(happyTurn);
    const runtime = new AgentSdkRuntime({ query, shellEnv: { ...shellEnv, CLAUDECODE: "1" }, env: { ANTHROPIC_BASE_URL: "https://gateway.example.com" }, skillsSource: "/nowhere" });
    await collect(runtime.runTurn(turn("worker")));
    expect(calls[0]!.options.env).toMatchObject({ ANTHROPIC_BASE_URL: "https://gateway.example.com" });
    const plain = fake(happyTurn);
    await collect(new AgentSdkRuntime({ query: plain.query, shellEnv: { ...shellEnv, ANTHROPIC_BASE_URL: "https://proxy.example.com" }, skillsSource: "/nowhere" }).runTurn(turn("worker")));
    expect(plain.calls[0]!.options.env).toMatchObject({ ANTHROPIC_BASE_URL: "https://proxy.example.com" });
  });

  it("reports a failed turn with the SDK's reason", async () => {
    const { query } = fake([
      msg({ type: "system", subtype: "init", session_id: SESSION }),
      msg({ type: "result", subtype: "error_max_budget_usd", is_error: true, total_cost_usd: 2.01, session_id: SESSION }),
    ]);
    const events = await collect(new AgentSdkRuntime({ query, shellEnv, skillsSource: "/nowhere" }).runTurn(turn("worker")));
    expect(events.slice(-2)).toEqual([
      { type: "error", message: "Hit this turn's spending cap" },
      { type: "done", costUsd: 2.01, sessionTotal: true, summary: null },
    ]);
  });

  it("passes a rate limit on, with its reset time, so the agent waits instead of failing", async () => {
    const { query } = fake([
      msg({ type: "system", subtype: "init", session_id: SESSION }),
      msg({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1_900_000_000 } }),
      msg({ type: "assistant", error: "rate_limit", message: { content: [{ type: "text", text: "You've hit your limit" }] } }),
      msg({ type: "result", subtype: "success", is_error: true, total_cost_usd: 0.1, result: "You've hit your limit", session_id: SESSION }),
    ]);
    const events = await collect(new AgentSdkRuntime({ query, shellEnv, skillsSource: "/nowhere" }).runTurn(turn("worker")));
    expect(events).toContainEqual({ type: "error", message: "You've hit your limit", rateLimit: { resetsAt: 1_900_000_000 } });
  });

  it("turns an SDK exception into an error the reader can act on", async () => {
    const { query } = fake(() =>
      (async function* () {
        yield msg({ type: "system", subtype: "init", session_id: SESSION });
        throw new Error("Claude Code process exited with code 1\nstack…");
      })(),
    );
    const events = await collect(new AgentSdkRuntime({ query, shellEnv, skillsSource: "/nowhere" }).runTurn(turn("worker")));
    expect(events.slice(-2)).toEqual([
      { type: "error", message: "Claude Code process exited with code 1" },
      // Not a session total: a $0 total would wipe the session's running cost.
      { type: "done", costUsd: 0, summary: null },
    ]);
  });

  it("stops the SDK when the turn is stopped", async () => {
    const stop = new AbortController();
    // Read while the turn is still running: the runtime stops the SDK at every turn's end anyway.
    let stoppedMidTurn: boolean | undefined;
    const query: QueryFn = ({ options }) =>
      (async function* () {
        yield msg({ type: "system", subtype: "init", session_id: SESSION });
        stop.abort();
        stoppedMidTurn = options.abortController.signal.aborted;
        throw new Error("Operation aborted");
      })();
    const events = await collect(new AgentSdkRuntime({ query, shellEnv, skillsSource: "/nowhere" }).runTurn(turn("worker", {}, stop.signal)));
    expect(stoppedMidTurn).toBe(true);
    expect(events.at(-2)).toEqual({ type: "error", message: "Stopped" });
  });

  it("uses the team's model from Settings for later turns", async () => {
    const { query, calls } = fake(happyTurn);
    const runtime = new AgentSdkRuntime({ query, shellEnv, skillsSource: "/nowhere", model: "sonnet" });
    runtime.configure({ model: "opus" });
    await collect(runtime.runTurn(turn("worker")));
    expect(calls[0]!.options.model).toBe("opus");
  });
});

// The SDK brings a 400 MB Claude Code, so only people who use this runtime install it.
describe("the SDK as an optional install", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as Record<string, Record<string, unknown>>;
  const name = "@anthropic-ai/claude-agent-sdk";

  it("isn't installed with Cubicle, and is pinned to one version everywhere", () => {
    expect(pkg.dependencies).not.toHaveProperty([name]);
    expect(pkg.peerDependencies![name]).toBe(SDK_VERSION);
    expect(pkg.peerDependenciesMeta![name]).toEqual({ optional: true });
    expect(pkg.devDependencies![name]).toBe(SDK_VERSION);
    expect(installedSdkVersion()).toBe(SDK_VERSION);
  });

  it("says how to install it when it's missing, and doesn't hide any other failure", async () => {
    const missing = () => Promise.reject(Object.assign(new Error("Cannot find package"), { code: "ERR_MODULE_NOT_FOUND" }));
    await expect(loadQuery(missing)).rejects.toThrow(`Run \`npm install -g ${name}@${SDK_VERSION}\``);
    await expect(loadQuery(() => Promise.reject(new Error("broken build")))).rejects.toThrow("broken build");
  });
});
