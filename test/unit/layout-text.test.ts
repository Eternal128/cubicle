// The words the new frame shows: the run summary in the top bar, and each
// person's role and status in the team list (which replaced the colour legend).
import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import type { Agent, Task } from "../../src/shared/types.js";
import { doing, roleLabel } from "../../src/web/panels/TeamList.js";
import { runSummary } from "../../src/web/ui/TopBar.js";

const tasks = (...statuses: Task["status"][]) => statuses.map((status) => ({ status }));
const team = () => initialState("acme", 2, true).agents;
const lead = () => team().find((a) => a.role === "lead")!;
const worker = (): Agent => ({ ...team().find((a) => a.role === "worker")!, skill: "frontend" });

describe("runSummary", () => {
  it("says there's nothing yet before the first plan", () => {
    expect(runSummary([])).toBe("No tasks yet");
  });

  it("counts only what's happening now, in the order work flows", () => {
    expect(runSummary(tasks("in_progress", "assigned", "checks", "backlog"))).toBe("1 planned, 2 building, 1 in checks");
    expect(runSummary(tasks("review", "done"))).toBe("1 ready for you");
  });

  it("falls back to the number done once everything is finished", () => {
    expect(runSummary(tasks("done", "done", "done"))).toBe("3 done");
  });
});

describe("the team list's words", () => {
  it("names each role the way the name tags do", () => {
    expect(roleLabel(lead())).toBe("Lead");
    expect(roleLabel(worker())).toBe("Frontend");
    expect(roleLabel({ ...worker(), skill: null })).toBe("Builder");
  });

  it("shows what someone is doing while they work, and their status otherwise", () => {
    expect(doing({ ...worker(), status: "working", activity: "Editing src/app.ts" })).toBe("Editing src/app.ts");
    expect(doing({ ...worker(), status: "waiting", activity: "Editing src/app.ts" })).toBe("Waiting for you");
    expect(doing({ ...worker(), status: "idle", activity: null })).toBe("Free");
  });

  it("says Paused before anything else", () => {
    expect(doing({ ...worker(), status: "working", activity: "Editing", paused: true })).toBe("Paused");
  });
});
