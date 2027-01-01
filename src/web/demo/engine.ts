// The hosted demo: Cubicle's real engine (store, task state machine, tool
// host, orchestrator) running inside the visitor's browser, with the scripted
// team and an in-memory repo. No server, no API key, nothing leaves the page.
// This is the ports-and-adapters design paying off (docs/decisions/003).
import { Orchestrator } from "../../server/core/orchestrator.js";
import { StallWatch } from "../../server/core/stalls.js";
import { Store } from "../../server/core/store.js";
import { initialState } from "../../server/core/team.js";
import { ToolError, ToolHost } from "../../server/core/tool-host.js";
import { TransitionError } from "../../server/core/tasks.js";
import { ScriptedRuntime } from "../../server/runtime/scripted.js";
import { MemoryWorkspace } from "../../server/workspace/memory.js";
import { CHECKERS } from "../../shared/checkers.js";
import { commentBody, type CommentInput, configSchema, type MessageMode, type Settings } from "../../shared/schemas.js";
import type { HistoryEvent, Issue, ServerEvent, SetupCheck, TaskDiff } from "../../shared/types.js";
import { recordHistory } from "../../server/core/history.js";
import { applySettings, currentSettings } from "../../server/core/settings.js";
import { DEMO_CHECKS } from "../../server/core/setup.js";
import { DEMO_STACK } from "../../server/core/stack.js";
import { type ConsoleRead, type ConsoleSummary, DemoConsoles } from "../../server/core/console-text.js";

// `?speed=fast` speeds the demo up (the browser tests use it); visitors get the normal pace.
const query = new URLSearchParams(typeof location !== "undefined" ? location.search : "");
const fast = query.get("speed") === "fast";
const STEP_MS = fast ? 120 : 900;
// `?merge=off` leaves pull requests open, so a browser test can read and comment on one without racing the merge.
const AUTO_MERGE_MS = query.get("merge") === "off" ? undefined : fast ? 3_000 : 20_000;
const REVIEW_MS = fast ? 800 : 6_000;
const PR_SYNC_MS = 2_000;

// The demo hires every checker, so each room in the office has someone in it.
const EVERY_CHECKER = Object.fromEntries(CHECKERS.map((c) => [c.role, { enabled: true, name: c.name }]));
// Like a person, the pretend merger waits until a task is ready for review (past every check).
const workspace = new MemoryWorkspace(undefined, undefined, {
  autoMergeMs: AUTO_MERGE_MS,
  reviewFirstPrMs: REVIEW_MS,
  outsideFailureOnPr: 2,
  readyToMerge: (url) => store.tasks().some((t) => t.prUrl === url && t.status === "review"),
});
const store = Store.load(initialState(workspace.repoName, 2, true, undefined, EVERY_CHECKER), null);
const history = recordHistory(store);
let tools: ToolHost | null = null;
const runtime = new ScriptedRuntime({ store, tools: () => tools!, workspace, stepMs: STEP_MS });
const orchestrator = new Orchestrator(store, runtime, workspace, {
  turnBudgetUsd: 1,
  agentBudgetUsd: 5,
  mcpUrl: () => "",
  mcpToken: () => "",
  afterTurn: (agentId) => tools?.afterTurn(agentId),
  deskSettled: (agentId) => tools?.deskSettled(agentId) ?? Promise.resolve(),
  resumePlan: () => tools?.resumePlan(),
  resumeTestRuns: () => tools?.resumeTestRuns(),
  reground: (agentId) => tools!.reground(agentId),
  // Read at each turn, after `config` below exists: the log shows each turn's model and effort, as a real team's does.
  costPolicy: () => ({ profile: config.costProfile, teamModel: config.model ?? null }),
  boardText: () => tools?.listTasks() ?? "",
  onToolCall: (agentId) => stalls.toolCall(agentId),
});
const stalls = new StallWatch(store, {
  minutes: () => config.nudgeAfterMinutes,
  now: Date.now,
  nudge: (agentId) => host.nudge(agentId, "Cubicle"),
});
let config = configSchema.parse({ workers: 2, ...EVERY_CHECKER });
const host = new ToolHost(
  store,
  workspace,
  (agentId, from, text, messageId, options) => orchestrator.notify(agentId, from, text, messageId, options),
  {
    approvePlans: () => config.approvePlans,
    leadBusy: () => orchestrator.isBusy(store.lead().id),
    agentBusy: (agentId) => orchestrator.isBusy(agentId),
    sandbox: () => config.sandbox,
    allowWebsite: (domain) => {
      config = { ...config, sandbox: { ...config.sandbox, allowedDomains: [...new Set([...config.sandbox.allowedDomains, domain])] } };
    },
  },
);
tools = host;
store.setStack(DEMO_STACK);
const consoles = new DemoConsoles((id) => store.agent(id)?.branch ?? null);

setInterval(() => {
  stalls.check();
  if (store.tasksWithStatus("review", "checks").length > 0 || store.tasks().some((t) => t.pendingComments?.length)) void host.syncPullRequests();
}, PR_SYNC_MS);

/** Sends a snapshot, then every change. Returns an unsubscribe function. */
export function subscribe(listener: (event: ServerEvent) => void): () => void {
  listener({ type: "snapshot", state: store.snapshot() });
  return store.subscribe(listener);
}

async function attempt(fn: () => unknown): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (error) {
    if (error instanceof ToolError || error instanceof TransitionError || error instanceof Error) return error.message;
    return "Something went wrong";
  }
}

const ensureRunning = () => {
  if (!store.running) orchestrator.start();
};

/** The same actions as the server's REST API. */
export const actions = {
  start: () => attempt(() => orchestrator.start()),
  stop: () => attempt(() => orchestrator.stop()),
  send: (text: string, to?: string, mode?: MessageMode) =>
    attempt(() => {
      ensureRunning();
      host.humanMessage(text, to, mode);
    }),
  answer: (id: string, answer: string) => attempt(() => host.answer(id, answer)),
  nudge: (agentId: string) =>
    attempt(() => {
      ensureRunning();
      host.nudge(agentId);
    }),
  control: (agentId: string, action: "pause" | "resume" | "restart") =>
    attempt(() => (action === "pause" ? orchestrator.pause(agentId) : action === "resume" ? orchestrator.resume(agentId) : orchestrator.restart(agentId))),
  dismiss: (id: string) => attempt(() => host.dismiss(id)),
  markDone: (taskId: string) => attempt(() => host.markDone(taskId)),
  getSettings: async (): Promise<Settings> => currentSettings(store.agents(), config),
  saveSettings: (settings: Settings) =>
    attempt(() => {
      config = applySettings({ store, orchestrator, runtime, tools: host }, settings, config);
    }),
  setup: async (): Promise<SetupCheck[]> => DEMO_CHECKS,
  detectStack: () => attempt(() => store.setStack(DEMO_STACK)),
  consoleStart: async (agentId: string, command: string): Promise<ConsoleSummary | string> => {
    try {
      return consoles.start(agentId, command, `${workspace.root}/.cubicle/desks/${agentId}`);
    } catch (error) {
      return (error as Error).message;
    }
  },
  consoleList: async (agentId: string): Promise<ConsoleSummary[]> => consoles.list(agentId),
  consoleRead: async (id: string, since: number): Promise<ConsoleRead | null> => consoles.read(id, since),
  consoleStop: (id: string) => attempt(() => consoles.stop()),
  syncPullRequests: () => attempt(() => host.syncPullRequests()),
  diff: async (taskId: string): Promise<TaskDiff | string> => {
    try {
      return await host.taskDiff(taskId);
    } catch (error) {
      return (error as Error).message;
    }
  },
  comment: (taskId: string, input: CommentInput) =>
    attempt(async () => {
      await host.commentOnTask(taskId, commentBody.parse(input));
      ensureRunning();
    }),
  issues: async (): Promise<{ issues: Issue[] | null }> => ({ issues: await host.listIssues() }),
  startIssue: async (n: number): Promise<string | null> => {
    try {
      await host.startIssue(n);
      ensureRunning();
      return null;
    } catch (error) {
      return (error as Error).message;
    }
  },
  history: async (): Promise<HistoryEvent[]> => history(),
};
