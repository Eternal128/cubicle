// The composition root: the only file that picks adapters and wires them
// together. Demo mode = scripted runtime + in-memory workspace; real mode =
// Claude Code + git worktrees. Everything else is the same code.
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { LEAD_NAME, WORKER_NAMES } from "../shared/names.js";
import type { CubicleConfig } from "../shared/schemas.js";
import type { Agent, TeamState } from "../shared/types.js";
import { Orchestrator } from "./core/orchestrator.js";
import { Store } from "./core/store.js";
import { ToolHost } from "./core/tool-host.js";
import { createHttpServer } from "./http/server.js";
import { ClaudeCodeRuntime } from "./runtime/claude-code.js";
import { ScriptedRuntime } from "./runtime/scripted.js";
import type { AgentRuntime } from "./runtime/types.js";
import { GitWorkspace } from "./workspace/git.js";
import { MemoryWorkspace } from "./workspace/memory.js";
import type { Workspace } from "./workspace/types.js";

export interface AppOptions {
  config: CubicleConfig;
  /** Repo to work on. Ignored in demo mode. */
  repoDir: string;
  demo: boolean;
  /** 0 picks a free port. */
  port: number;
  /** Built UI, or null. */
  webRoot: string | null;
  /** Demo speed: milliseconds per step. */
  demoStepMs?: number;
  /** Demo: merge PRs automatically after this long, so tasks reach Done. */
  demoAutoMergeMs?: number;
  /** How often to check open PRs on GitHub. */
  prSyncMs?: number;
  claudeCommand?: string;
}

export interface App {
  url: string;
  /** An agent's MCP secret (tests use it to act as an agent). */
  mcpToken(agentId: string): string;
  store: Store;
  tools: ToolHost;
  orchestrator: Orchestrator;
  workspace: Workspace;
  close(): Promise<void>;
}

function makeAgent(id: string, name: string, role: Agent["role"]): Agent {
  return { id, name, role, status: "off", activity: null, taskId: null, branch: null, sessionId: null, costUsd: 0, turns: 0 };
}

export function initialState(repoName: string, workers: number, demo: boolean): TeamState {
  return {
    repoName,
    running: false,
    demo,
    agents: [
      makeAgent("lead", LEAD_NAME, "lead"),
      ...WORKER_NAMES.slice(0, workers).map((name) => makeAgent(name.toLowerCase(), name, "worker")),
    ],
    tasks: [],
    messages: [],
    actionItems: [],
    log: [],
  };
}

/** Listens on `port`, or the next free one (up to 20 tries) if it's taken. 0 picks any. */
export async function listenOnFreePort(server: Server, port: number): Promise<void> {
  const tries = port === 0 ? 1 : 20;
  for (let i = 0; i < tries; i++) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port === 0 ? 0 : port + i, "127.0.0.1", () => {
          server.off("error", reject);
          resolve();
        });
      });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || i === tries - 1) {
        throw (error as NodeJS.ErrnoException).code === "EADDRINUSE"
          ? new Error(`Ports ${port} to ${port + tries - 1} are all in use. Pass a different one with --port.`)
          : error;
      }
    }
  }
}

export async function createApp(options: AppOptions): Promise<App> {
  const { config, demo } = options;

  const workspace: Workspace = demo
    ? new MemoryWorkspace(undefined, undefined, { autoMergeMs: options.demoAutoMergeMs })
    : await GitWorkspace.open(options.repoDir, config.baseBranch);

  const files = demo ? null : { state: join(workspace.root, ".cubicle", "state.json"), events: join(workspace.root, ".cubicle", "events.jsonl") };
  const store = Store.load(initialState(workspace.repoName, config.workers, demo), files);

  // Late-bound so runtime and tools can reference each other through the orchestrator.
  let tools: ToolHost | null = null;
  let baseUrl = "";

  const runtime: AgentRuntime = demo
    ? new ScriptedRuntime({ store, tools: () => tools!, workspace: workspace as MemoryWorkspace, stepMs: options.demoStepMs })
    : new ClaudeCodeRuntime({ command: options.claudeCommand, model: config.model, workerAllowedTools: config.workerAllowedTools });

  // A fresh secret per agent per run: only Cubicle's own Claude Code
  // processes can call an agent's tools.
  const mcpTokens = new Map(store.agents().map((a) => [a.id, randomBytes(24).toString("hex")]));
  const authorizeMcp = (agentId: string, header: string | undefined) => {
    const expected = mcpTokens.get(agentId);
    if (!expected || !header?.startsWith("Bearer ")) return false;
    const given = Buffer.from(header.slice(7));
    return given.length === expected.length && timingSafeEqual(given, Buffer.from(expected));
  };

  const orchestrator = new Orchestrator(store, runtime, workspace, {
    turnBudgetUsd: config.turnBudgetUsd,
    agentBudgetUsd: config.agentBudgetUsd,
    mcpUrl: (agentId) => `${baseUrl}/mcp/${agentId}`,
    mcpToken: (agentId) => mcpTokens.get(agentId) ?? "",
  });
  tools = new ToolHost(store, workspace, (agentId, from, text) => orchestrator.notify(agentId, from, text));

  const server = createHttpServer({ store, tools, orchestrator, webRoot: options.webRoot, authorizeMcp });
  await listenOnFreePort(server, options.port);
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;

  const syncMs = options.prSyncMs ?? (demo ? 2_000 : 60_000);
  const sync = setInterval(() => {
    if (store.tasksWithStatus("review").some((t) => t.prUrl)) void tools?.syncPullRequests();
  }, syncMs);
  sync.unref();

  return {
    url: `http://localhost:${port}`,
    mcpToken: (agentId) => mcpTokens.get(agentId) ?? "",
    store,
    tools,
    orchestrator,
    workspace,
    async close() {
      clearInterval(sync);
      orchestrator.stop();
      store.saveNow();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
