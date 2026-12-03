// The in-memory workspace recovers from a half-removed desk like the git one does.
import { describe, expect, it } from "vitest";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

describe("MemoryWorkspace: a half-removed desk", () => {
  it("moves it aside, says where, and makes the desk fresh", async () => {
    const ws = new MemoryWorkspace();
    await ws.createDesk("Ada", "feat/one");
    ws.halfRemoved.add("Ada");
    const desk = await ws.createDesk("Ada", "feat/one");
    expect(desk.saved).toMatch(/moved it to \/demo\/acme-store\/\.cubicle\/desks\/\.stale-ada-/);
    expect(ws.movedAside).toHaveLength(1);
    expect(ws.halfRemoved.has("Ada")).toBe(false);
    expect((await ws.createDesk("Ada", "feat/one")).saved).toBeUndefined();
  });

  it("recovers when removeDesk is asked first", async () => {
    const ws = new MemoryWorkspace();
    ws.halfRemoved.add("Ada");
    expect(await ws.removeDesk("Ada")).toContain(".stale-ada-");
  });
});
