// QA: more cases for the in-memory workspace's half-removed desk.
import { describe, expect, it } from "vitest";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

describe("MemoryWorkspace half-removed desk (QA)", () => {
  it("recovers even when the desk was never created, and reports saved", async () => {
    const ws = new MemoryWorkspace();
    ws.halfRemoved.add("Ada");
    const desk = await ws.createDesk("Ada", "feat/x");
    expect(desk.saved).toContain(".stale-ada-");
    expect(desk.path).toBe("/demo/acme-store/.cubicle/desks/ada");
    expect(ws.desks.get("Ada")).toBe(desk);
  });

  it("recovers when the half-removed desk was on another branch", async () => {
    const ws = new MemoryWorkspace();
    await ws.createDesk("Ada", "feat/a");
    ws.halfRemoved.add("Ada");
    const desk = await ws.createDesk("Ada", "feat/b");
    expect(desk.branch).toBe("feat/b");
    expect(desk.saved).toContain(".stale-ada-");
  });

  it("gives a different folder each time it happens", async () => {
    const ws = new MemoryWorkspace();
    ws.halfRemoved.add("Ada");
    await ws.createDesk("Ada", "feat/x");
    ws.halfRemoved.add("Ada");
    await ws.createDesk("Ada", "feat/x");
    expect(ws.movedAside).toHaveLength(2);
    expect(new Set(ws.movedAside).size).toBe(2);
  });

  it("only affects the marked worker", async () => {
    const ws = new MemoryWorkspace();
    await ws.createDesk("Bob", "feat/b");
    ws.halfRemoved.add("Ada");
    await ws.createDesk("Ada", "feat/a");
    expect(ws.desks.get("Bob")?.branch).toBe("feat/b");
    expect((await ws.createDesk("Bob", "feat/b")).saved).toBeUndefined();
    expect(ws.movedAside).toHaveLength(1);
  });

  it("a healthy desk reports nothing", async () => {
    const ws = new MemoryWorkspace();
    await ws.createDesk("Ada", "feat/x");
    expect(await ws.removeDesk("Ada")).toBeNull();
    expect(ws.movedAside).toEqual([]);
  });

  it("still reports uncommitted files for a healthy desk", async () => {
    const ws = new MemoryWorkspace();
    await ws.createDesk("Ada", "feat/x");
    ws.dirty.set("Ada", ["a.ts"]);
    expect(await ws.removeDesk("Ada")).toContain("uncommitted");
  });
});
