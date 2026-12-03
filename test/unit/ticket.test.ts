import { describe, expect, it } from "vitest";
import { partsOf, ticketBuild, ticketOwner, ticketProgress, ticketReady, ticketSpec, ticketTitle } from "../../src/server/core/ticket.js";
import type { Task, TaskSpec } from "../../src/shared/types.js";

const spec = (acceptance: string[], extra: Partial<TaskSpec> = {}): TaskSpec => ({
  goal: "g",
  acceptance,
  edgeCases: [],
  risk: "low",
  riskReasons: [],
  files: [],
  rules: [],
  ...extra,
});

let n = 0;
const part = (title: string, patch: Partial<Task> = {}): Task => ({
  id: `task_${++n}`,
  title,
  description: "",
  status: "done",
  assigneeId: null,
  branch: null,
  prUrl: null,
  note: null,
  partOf: "task_t",
  createdAt: n,
  updatedAt: n,
  ...patch,
});

describe("ticketTitle", () => {
  it("is the request's first line, cut for a card", () => {
    expect(ticketTitle("PROJ-12: Add retry\n\nMore detail")).toBe("PROJ-12: Add retry");
    expect(ticketTitle("x".repeat(100))).toHaveLength(80);
  });
});

describe("a ticket's parts", () => {
  it("are found in the order they were made", () => {
    const b = part("B", { createdAt: 2 });
    const a = part("A", { createdAt: 1 });
    expect(partsOf("task_t", [b, a, part("other", { partOf: "task_x" })]).map((p) => p.title)).toEqual(["A", "B"]);
  });

  it("are ready only when every one is folded in", () => {
    expect(ticketReady([])).toBe(false);
    expect(ticketReady([part("A"), part("B", { status: "in_progress" })])).toBe(false);
    expect(ticketReady([part("A"), part("B")])).toBe(true);
    expect(ticketProgress([part("A"), part("B", { status: "assigned" })])).toBe("1 of 2 parts in");
  });

  it("hand the ticket to whoever folded the last part in", () => {
    expect(ticketOwner([part("A", { assigneeId: "ada", foldedNo: 2 }), part("B", { assigneeId: "linus", foldedNo: 1 })])).toBe("ada");
  });
});

describe("the ticket's spec and build report", () => {
  const parts = [
    part("Client", {
      spec: spec(["Retries three times", "Waits longer each time"], { risk: "high", riskReasons: ["infra"], files: ["src/a.ts"] }),
      build: { summary: "", tested: { commands: ["npm test"] }, criteria: [{ criterion: 2, met: true, evidence: "b" }, { criterion: 1, met: true, evidence: "a" }] },
    }),
    part("UI", {
      spec: spec(["Shows the retry state"], { files: ["src/a.ts", "src/b.tsx"] }),
      build: { summary: "", tested: { commands: ["npm test", "npm run e2e"] }, criteria: [{ criterion: 1, met: false, evidence: "c" }] },
    }),
  ];

  it("has every part's criteria, named after its part, and is high risk if any part is", () => {
    const s = ticketSpec("PROJ-12: Retry uploads", parts);
    expect(s.acceptance).toEqual(["Client: Retries three times", "Client: Waits longer each time", "UI: Shows the retry state"]);
    expect(s).toMatchObject({ goal: "PROJ-12: Retry uploads", risk: "high", riskReasons: ["infra"], files: ["src/a.ts", "src/b.tsx"] });
  });

  it("numbers the answers to match the spec", () => {
    const b = ticketBuild(parts);
    expect(b.criteria).toEqual([
      { criterion: 2, met: true, evidence: "b" },
      { criterion: 1, met: true, evidence: "a" },
      { criterion: 3, met: false, evidence: "c" },
    ]);
    expect(b.tested.commands).toEqual(["npm test", "npm run e2e"]);
    expect(b.summary).toContain("- Client\n- UI");
  });
});
