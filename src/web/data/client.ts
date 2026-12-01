// The UI's actions. Each returns null on success or a readable error.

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

const server = {
  start: () => post("/api/team/start"),
  stop: () => post("/api/team/stop"),
  send: (text: string, to?: string) => post("/api/messages", { text, ...(to ? { to } : {}) }),
  answer: (id: string, answer: string) => post(`/api/actions/${id}/answer`, { answer }),
  nudge: (agentId: string) => post(`/api/agents/${agentId}/nudge`),
  control: (agentId: string, action: "pause" | "resume" | "restart") => post(`/api/agents/${agentId}/${action}`),
  dismiss: (id: string) => post(`/api/actions/${id}/dismiss`),
  markDone: (taskId: string) => post(`/api/tasks/${taskId}/done`),
  syncPullRequests: () => post("/api/tasks/sync"),
};

/** True in the hosted demo build (`npm run build:demo`): the team runs in the browser. */
export const HOSTED_DEMO = import.meta.env.VITE_HOSTED_DEMO === "true";

const engine = () => import("../demo/engine.js");

const browser: typeof server = {
  start: async () => (await engine()).actions.start(),
  stop: async () => (await engine()).actions.stop(),
  send: async (text, to) => (await engine()).actions.send(text, to),
  answer: async (id, answer) => (await engine()).actions.answer(id, answer),
  nudge: async (agentId) => (await engine()).actions.nudge(agentId),
  control: async (agentId, action) => (await engine()).actions.control(agentId, action),
  dismiss: async (id) => (await engine()).actions.dismiss(id),
  markDone: async (taskId) => (await engine()).actions.markDone(taskId),
  syncPullRequests: async () => (await engine()).actions.syncPullRequests(),
};

export const api = HOSTED_DEMO ? browser : server;
