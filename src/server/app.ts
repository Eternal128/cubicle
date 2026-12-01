// The composition root: the only file that picks adapters and wires them
// together. Demo mode = scripted runtime + in-memory workspace; real mode =
// Claude Code + git worktrees. Everything else is the same code.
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

  const orchestrator = new Orchestrator(store, runtime, workspace, {
    turnBudgetUsd: config.turnBudgetUsd,
    agentBudgetUsd: config.agentBudgetUsd,
    mcpUrl: (agentId) => `${baseUrl}/mcp/${agentId}`,
  });
  tools = new ToolHost(store, workspace, (agentId, from, text) => orchestrator.notify(agentId, from, text));

  const server = createHttpServer({ store, tools, orchestrator, webRoot: options.webRoot });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;

  const syncMs = options.prSyncMs ?? (demo ? 2_000 : 60_000);
  const sync = setInterval(() => {
    if (store.tasksWithStatus("review").some((t) => t.prUrl)) void tools?.syncPullRequests();
  }, syncMs);
  sync.unref();

  return {
    url: `http://localhost:${port}`,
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
