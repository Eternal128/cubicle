// The composition root: the only file that picks adapters and wires them
// together. Demo mode = scripted runtime + in-memory workspace; real mode =
// Claude Code + git worktrees. Everything else is the same code.
import { makePrivate } from "./private.js";
import { lockOffice } from "./office-lock.js";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { Consoles } from "./console.js";
import { type ConsoleHost, DemoConsoles } from "./core/console-text.js";
import { DEMO_STACK } from "./core/stack.js";
import { detectRepoStack } from "./stack-detect.js";
import type { Settings } from "../shared/schemas.js";
import type { SetupCheck } from "../shared/types.js";
import { configPath, loadConfig, saveConfig } from "./config.js";
import { applySettings, configFor, currentSettings, mergeIntoFile } from "./core/settings.js";
import { DEMO_CHECKS } from "./core/setup.js";
import { runChecks } from "./doctor.js";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import type { CubicleConfig } from "../shared/schemas.js";
import { Orchestrator } from "./core/orchestrator.js";
import { StallWatch } from "./core/stalls.js";
import { type Persistence, Store } from "./core/store.js";
import { hiredCheckers, initialState } from "./core/team.js";
import { ToolHost } from "./core/tool-host.js";
import { createHttpServer } from "./http/server.js";
import { FilePersistence } from "./persistence.js";
import { recordHistory } from "./core/history.js";
import { AgentSdkRuntime } from "./runtime/agent-sdk.js";
import { ClaudeCodeRuntime, repoPrivatePaths } from "./runtime/claude-code.js";
import { CodexRuntime } from "./runtime/codex.js";
import { ScriptedRuntime } from "./runtime/scripted.js";
import { agentEnv } from "./runtime/agent-env.js";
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
  /** Demo: a pretend reviewer comments on the first PR this long after it opens. */
  demoReviewMs?: number;
  /** How often to check open PRs on GitHub. */
  prSyncMs?: number;
  claudeCommand?: string;
  /** Path to the `codex` binary, when the config's runtime is "codex" (tests pass a fake). */
  codexCommand?: string;
  /**
   * Where the team's state is saved between runs. By default .cubicle/ in the
   * repo, and nowhere in demo mode. Tests pass one kept in memory to restart
   * the app with the same state.
   */
  persistence?: Persistence;
}

export interface App {
  url: string;
  /** The port the server listens on (the next free one if the one asked for was taken). */
  port: number;
  /** A new id every run, served at /api/office and written to .cubicle/server.json, so `cubicle mcp` finds this office and not another. */
  instance: string;
  /** An agent's MCP secret (tests use it to act as an agent). */
  mcpToken(agentId: string): string;
  store: Store;
  tools: ToolHost;
  orchestrator: Orchestrator;
  workspace: Workspace;
  /**
   * Shuts Cubicle down. With keepAgents, agents in the middle of a turn finish
   * it on their own (the next start picks them up); otherwise they're stopped.
   */
  close(options?: { keepAgents?: boolean }): Promise<void>;
  /** Who was picked back up at start: agents that kept working while Cubicle was closed. */
  resumed: string[];
  /** Files in .cubicle/ that others could read, and Cubicle made private at start. */
  tightened: string[];
  /** Set when the saved state couldn't be read and was set aside: what happened, and where the old file is. */
  stateNotice: string | null;
  /** The current setting: should agents mid-turn keep working when Cubicle closes? */
  keepAgentsRunning(): boolean;
  /** Starts the team if it's stopped and gives the lead a request: the same as typing it in the chat. */
  /** Sends the lead a request. With a branch, it's one ticket, built in parts and shipped on that branch. */
  ask(request: string, branch?: string): Promise<void>;
  /** Secret-looking variables in your shell that agents don't get. */
  withheldEnv: string[];
}

export { initialState } from "./core/team.js";

/** Listens on `port`, or the next free one (up to 20 tries) if it's taken. 0 picks any. */
export async function listenOnFreePort(server: Server, port: number): Promise<void> {
  const tries = port === 0 ? 1 : Math.min(20, 65536 - port); // 65535 is the last port there is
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
          ? new Error(`${tries === 1 ? `Port ${port} is` : `Ports ${port} to ${port + tries - 1} are all`} in use. Pass a different one with --port.`)
          : error;
      }
    }
  }
}

export async function createApp(options: AppOptions): Promise<App> {
  const { config, demo } = options;
  let storeRef: Store | null = null; // for the demo's pretend merger, which is created before the store
  let liveConfig = config;
  // What commands run in a desk get (the console, QA's tests): the same as
  // agents, your shell minus its secrets plus what you configured, since a
  // desk holds agent-written code.
  const deskEnv = () => ({ ...agentEnv(process.env, liveConfig.passEnv, liveConfig.env).env, ...liveConfig.env });

  // The file is read again for each save: it may have been edited by hand since the start. Hand edits apply at the next start.
  const fileConfig = () => (existsSync(configPath(workspace.root)) ? loadConfig(workspace.root) : liveConfig);

  const workspace: Workspace = demo
    ? new MemoryWorkspace(undefined, undefined, {
        autoMergeMs: options.demoAutoMergeMs,
        reviewFirstPrMs: options.demoReviewMs,
        outsideFailureOnPr: 2,
        // Like a person: merge only once the task is ready for review (past its checks).
        readyToMerge: (url) => storeRef?.tasks().some((t) => t.prUrl === url && t.status === "review") ?? false,
      })
    : await GitWorkspace.open(options.repoDir, config.baseBranch, deskEnv, Date.now, { privatePaths: (root) => repoPrivatePaths(root, readdirSync(root)) });

  // One office per repo, checked before anything else: a second would run the same team again on the same desks and state.
  const lock = demo ? null : lockOffice(join(workspace.root, ".cubicle"));

  // .cubicle/ holds state, logs and secrets: private to you before anything is written to it.
  const tightened = demo ? [] : makePrivate(join(workspace.root, ".cubicle"));
  const persistence = options.persistence ?? (demo ? null : new FilePersistence(join(workspace.root, ".cubicle")));
  // Every checker is hired unless the config turns them off (ADR 029).
  const checkers = hiredCheckers(config);
  let store: Store;
  try {
    store = Store.load(initialState(workspace.repoName, config.workers, demo, config.team, checkers), persistence);
  } catch (error) {
    lock?.release(); // this office never opened
    throw new Error(`Cubicle can't read its saved state in .cubicle/state.json: ${(error as Error).message}`);
  }
  storeRef = store;
  const stateNotice = persistence instanceof FilePersistence ? persistence.notice : null;
  if (stateNotice) store.addMessage("Cubicle", "human", stateNotice);
  // Replay reads .cubicle/events.jsonl; runs that don't write it (the demo, or a test's own persistence) keep their history in memory.
  const eventLog = persistence instanceof FilePersistence ? persistence : null;
  const memoryHistory = eventLog ? null : recordHistory(store);
  const history = () => {
    if (!eventLog) return memoryHistory!();
    store.saveNow(); // events still waiting to be written
    return eventLog.readEvents();
  };
  if (config.officeName) store.setOfficeName(config.officeName);
  store.updateAgent(store.lead().id, { model: config.leadModel ?? null }); // the config decides, even over a saved state
  const detectStack = () => store.setStack(demo ? DEMO_STACK : detectRepoStack(workspace.root));
  detectStack();

  // Late-bound so runtime and tools can reference each other through the orchestrator.
  let tools: ToolHost | null = null;
  let baseUrl = "";

  // Read once: a .env added while Cubicle runs is covered from the next start (file tools are kept out of it at once).
  const privatePaths = demo ? [] : repoPrivatePaths(workspace.root, readdirSync(workspace.root));
  // Builders and QA may run the project's own commands, read each turn so a new test command or a re-detected stack applies.
  const projectCommands = () => {
    const stack = store.stack();
    return [liveConfig.testCommand, stack?.test, stack?.lint, stack?.typecheck, stack?.build];
  };
  const runtime: AgentRuntime = demo
    ? new ScriptedRuntime({ store, tools: () => tools!, workspace: workspace as MemoryWorkspace, stepMs: options.demoStepMs })
    : config.runtime === "codex"
      ? new CodexRuntime({
          command: options.codexCommand,
          model: config.model,
          mcpServers: config.mcpServers,
          env: config.env,
          passEnv: config.passEnv,
        })
      : config.runtime === "agent-sdk"
        ? new AgentSdkRuntime({
            model: config.model,
            workerAllowedTools: config.workerAllowedTools,
            projectCommands,
            mcpServers: config.mcpServers,
            env: config.env,
            sandbox: config.sandbox,
          privatePaths,
            passEnv: config.passEnv,
          })
        : new ClaudeCodeRuntime({
          runsDir: join(workspace.root, ".cubicle", "runs"),
          command: options.claudeCommand,
          model: config.model,
          workerAllowedTools: config.workerAllowedTools,
          projectCommands,
          mcpServers: config.mcpServers,
          env: config.env,
          sandbox: config.sandbox,
          privatePaths,
          passEnv: config.passEnv,
        });

  // A fresh secret per agent per run: only Cubicle's own Claude Code
  // processes can call an agent's tools.
  // Workers added later in Settings get theirs when they first need it.
  // Saved privately (not in demo mode), so an agent still working from before a
  // restart can still reach its tools once Cubicle is back (ADR 011). Only those
  // agents keep theirs: every other saved secret is dropped at start.
  const secretsFile = demo ? null : join(workspace.root, ".cubicle", "secrets.json");
  const mcpTokens = new Map<string, string>(secretsFile ? loadSecrets(secretsFile) : []);
  const tokenFor = (agentId: string): string => {
    let token = mcpTokens.get(agentId);
    if (!token && store.agent(agentId)) {
      mcpTokens.set(agentId, (token = randomBytes(24).toString("hex")));
      if (secretsFile) saveSecrets(secretsFile, mcpTokens);
    }
    return token ?? "";
  };
  const keepTokensOf = (agentIds: string[]) => {
    for (const id of [...mcpTokens.keys()]) if (!agentIds.includes(id)) mcpTokens.delete(id);
    if (secretsFile && existsSync(secretsFile)) saveSecrets(secretsFile, mcpTokens);
  };
  const authorizeMcp = (agentId: string, header: string | undefined) => {
    const expected = tokenFor(agentId);
    if (!expected || !header?.startsWith("Bearer ")) return false;
    const given = Buffer.from(header.slice(7));
    return given.length === expected.length && timingSafeEqual(given, Buffer.from(expected));
  };

  const orchestrator = new Orchestrator(store, runtime, workspace, {
    turnBudgetUsd: config.turnBudgetUsd,
    agentBudgetUsd: config.agentBudgetUsd,
    rateLimitMaxWaitHours: config.rateLimitMaxWaitHours,
    mcpUrl: (agentId) => `${baseUrl}/mcp/${agentId}`,
    mcpToken: tokenFor,
    afterTurn: (agentId) => tools?.afterTurn(agentId),
    deskSettled: (agentId) => tools?.deskSettled(agentId) ?? Promise.resolve(),
    resumePlan: () => tools?.resumePlan(),
    resumeTestRuns: () => tools?.resumeTestRuns(),
    reground: (agentId) => tools!.reground(agentId),
    costPolicy: () => ({ profile: liveConfig.costProfile, teamModel: liveConfig.model ?? null }),
    // Skills load through Claude Code's Skill tool from the pack Cubicle installs; Codex has neither, so its agents work without them.
    agentSkills: () => liveConfig.agentSkills && config.runtime !== "codex",
    boardText: () => tools?.listTasks() ?? "",
    onReattached: keepTokensOf,
    onToolCall: (agentId) => stalls.toolCall(agentId),
  });
  const stalls = new StallWatch(store, {
    minutes: () => liveConfig.nudgeAfterMinutes,
    now: Date.now,
    nudge: (agentId) => tools?.nudge(agentId, "Cubicle"),
  });
  tools = new ToolHost(
    store,
    workspace,
    (agentId, from, text, messageId, options) => orchestrator.notify(agentId, from, text, messageId, options),
    {
      testCommand: () => liveConfig.testCommand ?? null,
      approvePlans: () => liveConfig.approvePlans,
      agentSkills: () => liveConfig.agentSkills && config.runtime !== "codex",
      leadBusy: () => orchestrator.isBusy(store.lead().id),
      agentBusy: (agentId) => orchestrator.isBusy(agentId),
      pendingMail: (agentId) => orchestrator.pendingMail(agentId),
      sandbox: () => liveConfig.sandbox,
      allowWebsite: (domain) => {
        const before = liveConfig;
        const sandbox = { ...liveConfig.sandbox, allowedDomains: [...new Set([...liveConfig.sandbox.allowedDomains, domain])] };
        liveConfig = { ...liveConfig, sandbox };
        const { model, workerAllowedTools, mcpServers, env } = liveConfig;
        runtime.configure?.({ model, workerAllowedTools, mcpServers, env, sandbox }); // all of it: configure() treats a missing model as "default"
        if (demo) return;
        try {
          saveConfig(workspace.root, mergeIntoFile(before, liveConfig, fileConfig()));
        } catch (error) {
          // Say so rather than write over a file someone is in the middle of editing.
          store.addMessage("Cubicle", "human", `${domain} is allowed until Cubicle closes, but it couldn't be saved. ${(error as Error).message}`);
        }
      },
    },
  );

  const settings = {
    get: () => currentSettings(store.agents(), liveConfig),
    save: (body: Settings) => {
      // Worked out before anything is applied: a config file that can't be read or merged refuses the save.
      const toSave = demo ? null : mergeIntoFile(liveConfig, configFor(body, liveConfig), fileConfig());
      liveConfig = applySettings({ store, orchestrator, runtime, tools }, body, liveConfig);
      if (toSave) saveConfig(workspace.root, toSave);
    },
  };
  const setup = async (): Promise<SetupCheck[]> =>
    demo ? DEMO_CHECKS : runChecks(workspace.root, undefined, undefined, { sandbox: liveConfig.sandbox.enabled, runtime: config.runtime });

  // The desk console runs in a worker's worktree when it has one, otherwise the repo.
  const consoles: ConsoleHost = demo
    ? new DemoConsoles((id) => store.agent(id)?.branch ?? null)
    : new Consoles(deskEnv);
  const consoleCwd = (agentId: string) => {
    const agent = store.agent(agentId);
    if (agent?.role === "worker" && workspace instanceof GitWorkspace) {
      const desk = workspace.deskPath(agent.name);
      if (existsSync(desk)) return desk;
    }
    return workspace.root;
  };

  const instance = randomUUID();
  const server = createHttpServer({
    instance,
    store,
    tools,
    orchestrator,
    webRoot: options.webRoot,
    authorizeMcp,
    settings,
    setup,
    detectStack,
    consoles,
    consoleCwd,
    history,
  });
  await listenOnFreePort(server, options.port).catch((error: unknown) => {
    lock?.release(); // this office never opened: the next try may take the lock
    throw error;
  });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;

  const syncMs = options.prSyncMs ?? (demo ? 2_000 : 60_000);
  // Agents that kept working while Cubicle was closed: follow them again.
  const resumed = orchestrator.reattach();

  const sync = setInterval(() => {
    stalls.check();
    // Checks also settle without a PR link (no GitHub remote), so they count too.
    const comments = store.tasks().some((t) => t.pendingComments?.length); // waiting for a builder who was busy
    const ticket = tools?.openTicket()?.status === "backlog"; // built, but its pull request couldn't be opened last time
    if (comments || ticket || store.tasksWithStatus("checks").length > 0 || store.tasksWithStatus("review").some((t) => t.prUrl)) void tools?.syncPullRequests();
  }, syncMs);
  sync.unref();

  return {
    url: `http://localhost:${port}`,
    port,
    instance,
    mcpToken: tokenFor,
    store,
    tools,
    orchestrator,
    workspace,
    resumed,
    tightened,
    stateNotice,
    withheldEnv: demo ? [] : agentEnv(process.env, config.passEnv, config.env).withheld,
    // Codex and Agent SDK turns run inside this process and can't be picked up again, so they stop with Cubicle.
    keepAgentsRunning: () => !demo && liveConfig.keepAgentsRunning && config.runtime === "claude",
    async ask(request, branch) {
      if (branch) await tools.startTicket(request, branch); // first: a refused ticket mustn't start the team
      if (!store.running) orchestrator.start();
      if (!branch) tools.humanMessage(request);
    },
    async close(closeOptions = {}) {
      clearInterval(sync);
      consoles.stopAll();
      workspace.close();
      if (closeOptions.keepAgents) {
        // Leave them to finish their turns; the next start picks them back up.
        orchestrator.detach();
        for (const id of orchestrator.busyAgents()) store.updateAgent(id, { activity: "Working while Cubicle is closed" });
      } else {
        orchestrator.stop();
      }
      store.saveNow();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      lock?.release();
    },
  };
}

function loadSecrets(file: string): [string, string][] {
  try {
    return Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, string>).filter(([, v]) => typeof v === "string");
  } catch {
    return [];
  }
}

function saveSecrets(file: string, tokens: Map<string, string>) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(Object.fromEntries(tokens)), { mode: 0o600 });
}
