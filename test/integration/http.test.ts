import { request } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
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
    expect(state.agents.map((a: { name: string }) => a.name)).toEqual(["Morgan", "Ada", "Linus"]);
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

  it("answers 404 for unknown API routes and 409 for illegal moves", async () => {
    expect((await fetch(url("/api/nope"))).status).toBe(404);
    const task = app.store.addTask("T", "D");
    const res = await fetch(url(`/api/tasks/${task.id}/done`), { method: "POST" });
    expect(res.status).toBe(409);
  });
});
