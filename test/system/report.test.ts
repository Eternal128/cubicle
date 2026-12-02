// The report against a real run: the scripted team works from request to
// merge, the store saves its state and event log as it does to .cubicle/,
// and the report must agree with what the team actually did and spent.
import { afterEach, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { buildReport, type HistoryEvent } from "../../src/server/core/report.js";
import type { Persistence } from "../../src/server/core/store.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import type { TeamState } from "../../src/shared/types.js";
import { demoApp } from "../helpers.js";

let app: App | null = null;
afterEach(() => app?.close());

/** Like FilePersistence, but in memory: the latest state, and every event line. */
function recordingPersistence() {
  const saved: { state: TeamState | null; events: HistoryEvent[] } = { state: null, events: [] };
  const persistence: Persistence = {
    load: () => null,
    save: (state) => {
      saved.state = structuredClone(state);
    },
    append: (lines) => {
      for (const line of lines) saved.events.push(JSON.parse(line) as HistoryEvent);
    },
  };
  return { saved, persistence };
}

it("matches what the demo team did, merged and spent", async () => {
  const { saved, persistence } = recordingPersistence();
  app = await demoApp({ persistence, approvePlans: true });
  const { store, tools, orchestrator } = app;
  orchestrator.start();
  tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
  await orchestrator.whenIdle();

  // Start the plan, answer every question, then merge every PR.
  for (let round = 0; round < 5; round++) {
    const open = store.snapshot().actionItems.filter((i) => i.answer === null);
    if (open.length === 0) break;
    for (const item of open) tools.answer(item.id, item.plan ? "Start" : (item.options?.[0]?.label ?? "Yes"));
    await orchestrator.whenIdle();
  }
  const ws = app.workspace as MemoryWorkspace;
  for (const url of ws.pullRequests.keys()) ws.merge(url);
  await tools.syncPullRequests();
  await orchestrator.whenIdle();
  store.saveNow();

  const report = buildReport({ state: saved.state!, events: saved.events, since: null, now: Date.UTC(2030, 0, 1) });
  const tasks = store.tasks();
  expect(tasks.length).toBeGreaterThan(0);
  expect(report.tasks.done).toBe(tasks.length);
  expect(report.pullRequests).toEqual({ opened: tasks.length, merged: tasks.length });
  // Every task went through QA and review, and each verdict is counted once.
  expect(report.checks.find((c) => c.gate === "qa")?.tasks).toBe(tasks.length);
  expect(report.checks.find((c) => c.gate === "review")?.tasks).toBe(tasks.length);
  expect(report.qa.runs).toBeGreaterThanOrEqual(tasks.length);
  expect(report.qa.passed + report.qa.failed).toBe(report.qa.runs);
  // Each run is counted once, though many saved copies of a task hold it.
  const runs = new Set(saved.events.flatMap((e) => (e.type === "task" && e.task.qa ? [`${e.task.id}:${e.task.qa.at}`] : [])));
  expect(report.qa.runs).toBe(runs.size);
  expect(report.decisions.plansStarted).toBe(1);
  expect(report.decisions.answered).toBeGreaterThanOrEqual(1);
  // Spend from the event log adds up to what each agent shows.
  const spent = store.agents().reduce((sum, a) => sum + a.costUsd, 0);
  expect(report.cost.totalUsd).toBeCloseTo(spent, 4);
  // Each task carries its own cost, and it is what the report shows for it.
  expect(report.cost.perTaskRecorded).toBe(true);
  for (const task of tasks) {
    expect(task.costUsd).toBeGreaterThan(0);
    expect(report.rows.tasks.find((r) => r.id === task.id)?.costUsd).toBe(task.costUsd);
  }
});
