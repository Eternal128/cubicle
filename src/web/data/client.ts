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

export const api = {
  start: () => post("/api/team/start"),
  stop: () => post("/api/team/stop"),
  send: (text: string, to?: string) => post("/api/messages", { text, ...(to ? { to } : {}) }),
  answer: (id: string, answer: string) => post(`/api/actions/${id}/answer`, { answer }),
  nudge: (agentId: string) => post(`/api/agents/${agentId}/nudge`),
  markDone: (taskId: string) => post(`/api/tasks/${taskId}/done`),
  syncPullRequests: () => post("/api/tasks/sync"),
};
