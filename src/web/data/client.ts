// The UI's actions. Each returns null on success or a readable error.
import type { CommentInput, MessageMode, Settings } from "../../shared/schemas.js";
import type { HistoryEvent, Issue, SetupCheck, TaskDiff } from "../../shared/types.js";

/** A desk-console command, as the server reports it. */
export interface ConsoleRun {
  id: string;
  command: string;
  cwd: string;
  done: boolean;
  exitCode: number | null;
}
export interface ConsoleChunk {
  lines: string[];
  next: number;
  done: boolean;
  exitCode: number | null;
}

async function post(path: string, body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return data.error ?? `Request failed (${res.status})`;
  } catch {
    return "Can't reach Cubicle. Is it still running?";
  }
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(path);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

const server = {
  getSettings: () => getJson<Settings>("/api/settings"),
  saveSettings: (settings: Settings) => post("/api/settings", settings),
  setup: () => getJson<SetupCheck[]>("/api/setup"),
  detectStack: () => post("/api/stack/detect"),
  /** Starts a command in an agent's desk. Returns the run, or an error sentence. */
  consoleStart: async (agentId: string, command: string): Promise<ConsoleRun | string> => {
    try {
      const res = await fetch(`/api/agents/${agentId}/console`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ command }),
      });
      const data = (await res.json().catch(() => ({}))) as ConsoleRun & { error?: string };
      return res.ok ? data : (data.error ?? `Request failed (${res.status})`);
    } catch {
      return "Can't reach Cubicle. Is it still running?";
    }
  },
  /** An agent's commands, oldest first, finished ones too. Null if Cubicle can't be reached. */
  consoleList: (agentId: string) => getJson<ConsoleRun[]>(`/api/agents/${agentId}/console`),
  /** New output. "gone": Cubicle doesn't know the command (it restarted). Null: no answer, worth asking again. */
  consoleRead: async (id: string, since: number): Promise<ConsoleChunk | "gone" | null> => {
    try {
      const res = await fetch(`/api/console/${id}?since=${since}`);
      return res.ok ? ((await res.json()) as ConsoleChunk) : res.status === 404 ? "gone" : null;
    } catch {
      return null;
    }
  },
  consoleStop: (id: string) => post(`/api/console/${id}/stop`),
  start: () => post("/api/team/start"),
  stop: () => post("/api/team/stop"),
  send: (text: string, to?: string, mode?: MessageMode) => post("/api/messages", { text, ...(to ? { to } : {}), ...(mode === "ask" ? { mode } : {}) }),
  answer: (id: string, answer: string) => post(`/api/actions/${id}/answer`, { answer }),
  nudge: (agentId: string) => post(`/api/agents/${agentId}/nudge`),
  control: (agentId: string, action: "pause" | "resume" | "restart") => post(`/api/agents/${agentId}/${action}`),
  dismiss: (id: string) => post(`/api/actions/${id}/dismiss`),
  markDone: (taskId: string) => post(`/api/tasks/${taskId}/done`),
  syncPullRequests: () => post("/api/tasks/sync"),
  /** A task's diff, or an error sentence. */
  diff: async (taskId: string): Promise<TaskDiff | string> => {
    try {
      const res = await fetch(`/api/tasks/${taskId}/diff`);
      const data = (await res.json().catch(() => ({}))) as TaskDiff & { error?: string };
      return res.ok ? data : (data.error ?? `Request failed (${res.status})`);
    } catch {
      return "Can't reach Cubicle. Is it still running?";
    }
  },
  comment: (taskId: string, comment: CommentInput) => post(`/api/tasks/${taskId}/comments`, comment),
  /** Open GitHub issues (null: the repo isn't on GitHub), or null if Cubicle can't be reached. */
  issues: () => getJson<{ issues: Issue[] | null }>("/api/issues"),
  startIssue: (n: number) => post(`/api/issues/${n}/start`),
  /** Everything recorded so far, for replay. */
  history: () => getJson<HistoryEvent[]>("/api/history"),
};

/** True in the hosted demo build (`npm run build:demo`): the team runs in the browser. */
export const HOSTED_DEMO = import.meta.env.VITE_HOSTED_DEMO === "true";

const engine = () => import("../demo/engine.js");

const browser: typeof server = {
  getSettings: async () => (await engine()).actions.getSettings(),
  saveSettings: async (settings) => (await engine()).actions.saveSettings(settings),
  setup: async () => (await engine()).actions.setup(),
  detectStack: async () => (await engine()).actions.detectStack(),
  consoleStart: async (agentId, command) => (await engine()).actions.consoleStart(agentId, command),
  consoleList: async (agentId) => (await engine()).actions.consoleList(agentId),
  consoleRead: async (id, since) => (await engine()).actions.consoleRead(id, since),
  consoleStop: async (id) => (await engine()).actions.consoleStop(id),
  start: async () => (await engine()).actions.start(),
  stop: async () => (await engine()).actions.stop(),
  send: async (text, to, mode) => (await engine()).actions.send(text, to, mode),
  answer: async (id, answer) => (await engine()).actions.answer(id, answer),
  nudge: async (agentId) => (await engine()).actions.nudge(agentId),
  control: async (agentId, action) => (await engine()).actions.control(agentId, action),
  dismiss: async (id) => (await engine()).actions.dismiss(id),
  markDone: async (taskId) => (await engine()).actions.markDone(taskId),
  syncPullRequests: async () => (await engine()).actions.syncPullRequests(),
  diff: async (taskId) => (await engine()).actions.diff(taskId),
  comment: async (taskId, comment) => (await engine()).actions.comment(taskId, comment),
  issues: async () => (await engine()).actions.issues(),
  startIssue: async (n) => (await engine()).actions.startIssue(n),
  history: async () => (await engine()).actions.history(),
};

export const api = HOSTED_DEMO ? browser : server;
