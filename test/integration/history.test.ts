// Replay's history: read back from .cubicle/events.jsonl, or kept in memory
// for the demo, and served at /api/history.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { recordHistory } from "../../src/server/core/history.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { FilePersistence } from "../../src/server/persistence.js";
import type { HistoryEvent } from "../../src/shared/types.js";
import { demoApp } from "../helpers.js";

const line = (at: number, running: boolean) => JSON.stringify({ at, type: "team", running });

describe("reading events.jsonl back", () => {
  it("skips lines that aren't events, and starts cleanly when it only reads the newest part", () => {
    const dir = mkdtempSync(join(tmpdir(), "cubicle-history-"));
    const persistence = new FilePersistence(dir);
    expect(persistence.readEvents()).toEqual([]);
    writeFileSync(join(dir, "events.jsonl"), [line(1, true), '{"at": 2, "type": "nonsense"}', "{torn", line(3, false), ""].join("\n"));
    expect(persistence.readEvents().map((e) => e.at)).toEqual([1, 3]);
    // Only the last ~40 bytes: the cut first line is dropped, not misread.
    expect(persistence.readEvents(40).map((e) => e.at)).toEqual([3]);
  });

  it("reads back across a rotation when the current log is short, newest first up to the limit", () => {
    const dir = mkdtempSync(join(tmpdir(), "cubicle-history-"));
    const persistence = new FilePersistence(dir);
    writeFileSync(join(dir, "events-000001-2026-12-01T10-00-00-000Z.jsonl"), [line(1, true), line(2, false), ""].join("\n"));
    writeFileSync(join(dir, "events-000002-2026-12-01T11-00-00-000Z.jsonl"), [line(3, true), line(4, false), ""].join("\n"));
    writeFileSync(join(dir, "events.jsonl"), [line(5, true), ""].join("\n"));
    expect(persistence.readEvents().map((e) => e.at)).toEqual([1, 2, 3, 4, 5]);
    // Room for the current log and the newest rotated one's last line only.
    const bytes = line(5, true).length + 1 + line(4, false).length + 1;
    expect(persistence.readEvents(bytes + 3).map((e) => e.at)).toEqual([4, 5]);
  });

  it("is what the store wrote", () => {
    const dir = mkdtempSync(join(tmpdir(), "cubicle-history-"));
    const persistence = new FilePersistence(dir);
    const store = Store.load(initialState("shop", 1, false), persistence);
    store.setRunning(true);
    store.addMessage("human", "lead", "Add search");
    store.saveNow();
    expect(persistence.readEvents().map((e) => e.type)).toEqual(["team", "message"]);
  });
});

describe("history in memory (the demo)", () => {
  it("keeps every event with its time, dropping the oldest past the cap", () => {
    const store = Store.load(initialState("shop", 1, true), null);
    let t = 100;
    const history = recordHistory(store, () => t++, 3);
    for (const text of ["a", "b", "c", "d"]) store.addMessage("human", "lead", text);
    const events = history();
    expect(events.map((e) => (e.type === "message" ? e.message.text : e.type))).toEqual(["b", "c", "d"]);
    expect(events.map((e) => e.at)).toEqual([101, 102, 103]);
  });

  it("keeps each event as it was, even when the store updates the object later", () => {
    const store = Store.load(initialState("shop", 1, true), null);
    const history = recordHistory(store);
    const sent = store.addMessage("human", "lead", "Hi");
    store.updateMessage(sent.id, { delivery: "seen" });
    const first = history().find((e) => e.type === "message")!;
    expect(first.type === "message" && first.message.delivery).toBeFalsy();
  });
});

describe("GET /api/history", () => {
  let app: App;
  afterEach(() => app.close());

  it("serves the demo team's history, in order", async () => {
    app = await demoApp();
    app.orchestrator.start();
    app.tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await app.orchestrator.whenIdle();
    const res = await fetch(`${app.url}/api/history`);
    expect(res.status).toBe(200);
    const events = (await res.json()) as HistoryEvent[];
    expect(events.length).toBeGreaterThan(20);
    expect(events.some((e) => e.type === "message" && e.message.text.startsWith("Plan:"))).toBe(true);
    expect(events.every((e, i) => i === 0 || e.at >= events[i - 1]!.at)).toBe(true);
  });
});
