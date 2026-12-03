import { request } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
beforeEach(async () => {
  app = await demoApp();
});
afterEach(() => app.close());

const url = (path: string) => `${app.url}${path}`;

describe("HTTP API", () => {
  it("serves the state", async () => {
    const state = await (await fetch(url("/api/state"))).json();
    expect(state.agents.map((a: { name: string }) => a.name)).toEqual(["Dr. Deadline", "Ada", "Linus", "Margaret", "Radia", "Vint", "Donald", "Edsger"]);
    expect(state.demo).toBe(true);
  });

  it("rejects other hosts (DNS rebinding)", async () => {
    // fetch() won't let us set Host, so use a raw request.
    const port = new URL(app.url).port;
    const status = await new Promise<number>((resolve, reject) => {
      request({ host: "127.0.0.1", port, path: "/api/state", headers: { host: "evil.example.com" } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      })
        .on("error", reject)
        .end();
    });
    expect(status).toBe(403);
  });

  it("rejects cross-site requests", async () => {
    const res = await fetch(url("/api/team/start"), { method: "POST", headers: { origin: "https://evil.example.com" } });
    expect(res.status).toBe(403);
    expect(app.store.running).toBe(false);
  });

  it("validates bodies", async () => {
    const res = await fetch(url("/api/messages"), { method: "POST", body: JSON.stringify({ text: "" }) });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/text/);
  });

  it("starts a ticket when a message names a branch, and says why it can't", async () => {
    const post = (body: object) => fetch(url("/api/messages"), { method: "POST", body: JSON.stringify(body) });
    const bad = await post({ text: "PROJ-1: Retry uploads", branch: "main" });
    expect(bad.status).toBe(409);
    expect((await bad.json()).error).toMatch(/never works on/);

    const ok = await post({ text: "PROJ-1: Retry uploads", branch: "feature/PROJ-1-retry" });
    expect(ok.status).toBe(200);
    const { ticketId } = await ok.json();
    expect(app.store.task(ticketId)).toMatchObject({ ticket: true, branch: "feature/PROJ-1-retry" });
    app.orchestrator.stop();
  });

  it("streams a snapshot, then live events", async () => {
    const controller = new AbortController();
    const res = await fetch(url("/api/events"), { signal: controller.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const read = async () => decoder.decode((await reader.read()).value);

    expect(await read()).toMatch(/^data: \{"type":"snapshot"/);
    app.store.addMessage("human", "lead", "hello");
    expect(await read()).toContain('"type":"message"');
    controller.abort();
  });

  it("refuses MCP calls without the agent's secret", async () => {
    const call = (auth?: string) =>
      fetch(url("/mcp/lead"), {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(auth ? { authorization: auth } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect((await call(`Bearer ${app.mcpToken("ada")}`)).status).toBe(401); // another agent's secret
    expect((await fetch(url("/mcp/nobody"), { method: "POST" })).status).toBe(401);
  });

  it("answers 404 for unknown API routes and 409 for illegal moves", async () => {
    expect((await fetch(url("/api/nope"))).status).toBe(404);
    const task = app.store.addTask("T", "D");
    const res = await fetch(url(`/api/tasks/${task.id}/done`), { method: "POST" });
    expect(res.status).toBe(409);
  });

  it("serves a task's diff, and answers 404 with a sentence when there isn't one", async () => {
    const ws = app.workspace as MemoryWorkspace;
    const task = app.store.addTask("Add a footer", "D");
    const none = await fetch(url(`/api/tasks/${task.id}/diff`));
    expect(none.status).toBe(404);
    expect((await none.json()).error).toBe('"Add a footer" has no branch yet, so there\'s no diff.');
    const unknown = await fetch(url("/api/tasks/task_nope/diff"));
    expect(unknown.status).toBe(404);
    expect((await unknown.json()).error).toBe("No task task_nope.");

    app.store.updateTask(task.id, { branch: "feat/footer" });
    expect(await (await fetch(url(`/api/tasks/${task.id}/diff`))).json()).toEqual({ patch: "", cut: false });
    ws.commit("feat/footer", "Add it", ["src/footer.ts"]);
    const diff = await (await fetch(url(`/api/tasks/${task.id}/diff`))).json();
    expect(diff.patch).toContain("diff --git a/src/footer.ts b/src/footer.ts");
    ws.commit("feat/footer", "Huge", Array.from({ length: 4000 }, (_, i) => `src/generated/file-${i}.ts`));
    const huge = await (await fetch(url(`/api/tasks/${task.id}/diff`))).json();
    expect(huge.cut).toBe(true);
    expect(huge.patch).toHaveLength(200_000);
  });

  it("takes a comment on a line, and refuses missing or empty fields", async () => {
    const task = app.store.addTask("Add a footer", "D");
    app.store.updateTask(task.id, { status: "assigned", assigneeId: "ada", branch: "feat/footer" });
    const post = (body: object, id = task.id) => fetch(url(`/api/tasks/${id}/comments`), { method: "POST", body: JSON.stringify(body) });
    const good = { path: "src/footer.ts", line: 2, body: "Name this." };
    for (const field of ["path", "line", "body"] as const) {
      const missing = await post({ ...good, [field]: undefined });
      expect(missing.status).toBe(400);
      expect((await missing.json()).error).toContain(field);
    }
    expect((await post({ ...good, path: " " })).status).toBe(400);
    expect((await post({ ...good, body: "" })).status).toBe(400);
    expect((await post({ ...good, line: 0 })).status).toBe(400);
    expect(app.store.task(task.id)!.pendingComments).toBeUndefined();

    expect((await post(good, "task_nope")).status).toBe(404);
    const ok = await post(good);
    expect(ok.status).toBe(200);
    expect(app.store.task(task.id)!.pendingComments).toMatchObject([good]);
    app.orchestrator.stop();
  });
});

describe("GitHub issues", () => {
  it("lists the open issues and hands one to the lead, refusing one that isn't open", async () => {
    const list = (await (await fetch(url("/api/issues"))).json()) as { issues: { number: number }[] };
    expect(list.issues.map((i) => i.number)).toEqual([14, 11, 9]);
    const start = await fetch(url("/api/issues/11/start"), { method: "POST" });
    expect(start.status).toBe(200);
    const handoff = app.store.snapshot().messages.find((m) => m.from === "human" && m.text.includes("GitHub issue #11."));
    expect(handoff?.text).toContain("> Title: Add a Back to top button on long product lists");
    // A refused hand-off doesn't start a stopped team.
    app.orchestrator.stop();
    const missing = await fetch(url("/api/issues/404/start"), { method: "POST" });
    expect(app.store.running).toBe(false);
    expect(missing.status).toBe(409);
    expect(((await missing.json()) as { error: string }).error).toMatch(/isn't open on GitHub/);
  });
});

describe("the port", () => {
  it("is reported as a number from the server itself, not read back from the URL", () => {
    expect(app.port).toBeGreaterThan(0);
    expect(app.url).toBe(`http://localhost:${app.port}`);
  });
});

describe("listenOnFreePort", () => {
  it("moves to the next port when one is taken", async () => {
    const { createServer } = await import("node:http");
    const { listenOnFreePort } = await import("../../src/server/app.js");
    const first = createServer();
    await listenOnFreePort(first, 0);
    const taken = (first.address() as { port: number }).port;
    const second = createServer();
    await listenOnFreePort(second, taken);
    expect((second.address() as { port: number }).port).toBeGreaterThan(taken);
    first.close();
    second.close();
  });

  it("reads and saves settings, applying them at once", async () => {
    const settings = await (await fetch(url("/api/settings"))).json();
    expect(settings.team).toEqual([
      { name: "Ada", skill: "frontend" },
      { name: "Linus", skill: "backend" },
    ]);
    const res = await fetch(url("/api/settings"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...settings, team: [...settings.team, { name: "Grace", skill: "testing" }], agentBudgetUsd: 9, officeName: "HQ", leadModel: "haiku" }),
    });
    expect(res.status).toBe(200);
    expect(app.store.workers().map((w) => w.name)).toEqual(["Ada", "Linus", "Grace"]);
    expect(app.store.snapshot().officeName).toBe("HQ");
    expect(app.store.lead().model).toBe("haiku"); // the lead's next turn uses it

    const bad = await fetch(url("/api/settings"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...settings, team: [{ name: "Ada", skill: "frontend" }, { name: "ada", skill: "docs" }] }),
    });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/Two workers are called "ada"/);
    expect(app.store.workers()).toHaveLength(3); // nothing changed
  });

  it("runs the setup checklist", async () => {
    const checks = await (await fetch(url("/api/setup"))).json();
    expect(checks.map((c: { name: string }) => c.name)).toContain("Claude Code");
    expect(checks.every((c: { ok: boolean }) => c.ok)).toBe(true);
  });

  it("runs desk-console commands (pretend ones in the demo)", async () => {
    const res = await fetch(url("/api/agents/ada/console"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ command: "git status" }) });
    expect(res.status).toBe(200);
    const run = await res.json();
    const chunk = await (await fetch(url(`/api/console/${run.id}?since=0`))).json();
    expect(chunk).toMatchObject({ done: true, exitCode: 0 });
    expect(chunk.lines[0]).toMatch(/^On branch/);
    expect((await fetch(url("/api/agents/nobody/console"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ command: "ls" }) })).status).toBe(404);
    expect((await fetch(url("/api/agents/ada/console"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ command: "" }) })).status).toBe(400);
  });
});
