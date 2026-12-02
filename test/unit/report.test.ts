// The quality and cost report: worked out from saved state and the event
// log, with a fixed clock, so every number is known in advance.
import { describe, expect, it } from "vitest";
import { buildReport, formatReport, PER_TASK_NOT_RECORDED, reportCsvFiles } from "../../src/server/core/report.js";
import type { Task } from "../../src/shared/types.js";
import { DAY, ISSUE, reportHistory, SINCE, T0, TITLE_COMMA, TITLE_QUOTES } from "../fixtures/report-history.js";

const NOW = T0 + 5 * DAY;
/** A line of the text report: label and value in two columns. */
const line = (label: string, value: string) => `  ${label.padEnd(24)}${value}`;

describe("buildReport, all time", () => {
  const { state, events } = reportHistory();
  const report = buildReport({ state, events, since: null, now: NOW });

  it("counts tasks by where they are, and PRs opened and merged", () => {
    expect(report.tasks).toEqual({ done: 1, readyForYou: 1, inChecks: 1, open: 1, total: 4 });
    expect(report.pullRequests).toEqual({ opened: 3, merged: 1 });
    expect(report.rows.tasks.find((t) => t.id === "task_1")).toMatchObject({ assignee: "Ada", prOpenedAt: T0 + DAY, mergedAt: T0 + 2 * DAY });
  });

  it("says per check what passed first time, what was sent back, and the findings by severity", () => {
    expect(report.checks.map((c) => c.gate)).toEqual(["qa", "security", "review"]);
    expect(report.checks[0]).toMatchObject({ label: "QA", tasks: 2, passedFirstTime: 1, sentBack: 1, sendBacks: 1 });
    expect(report.checks[1]).toMatchObject({ label: "Security", tasks: 1, passedFirstTime: 1, sentBack: 0 });
    expect(report.checks[2]).toMatchObject({
      label: "Review",
      tasks: 2,
      passedFirstTime: 1,
      sentBack: 1,
      sendBacks: 1,
      findings: { critical: 0, required: 1, optional: 1, nit: 1 },
    });
    expect(report.rows.findings.find((f) => f.severity === "required")).toMatchObject({ taskTitle: TITLE_COMMA, issue: ISSUE, line: 12 });
  });

  it("counts each verdict once, however many saved copies of the task hold it", () => {
    expect(report.rows.checks).toHaveLength(3 + 1 + 3); // QA runs, security, reviews
    expect(report.qa).toEqual({ runs: 3, passed: 2, failed: 1, runByCubicle: 2, failingTests: 1 });
  });

  it("counts your decisions: questions, and plans started or changed", () => {
    expect(report.decisions).toEqual({ answered: 2, dismissed: 1, plansStarted: 1, plansChanged: 1, waiting: 1 });
    expect(report.rows.decisions.find((d) => d.id === "ask_q1")).toMatchObject({ askedBy: "Ada", outcome: "answered", decidedAt: T0 + 12 * 3_600_000 });
  });

  it("adds up cost from each agent's running total, by role and per merged PR", () => {
    expect(report.cost.totalUsd).toBe(3.15);
    expect(report.cost.byRole).toEqual([
      { role: "lead", label: "Lead", usd: 0.3 },
      { role: "worker", label: "Builders", usd: 2 },
      { role: "qa", label: "QA tester", usd: 0.45 },
      { role: "security", label: "Security auditor", usd: 0.1 },
      { role: "reviewer", label: "Code reviewer", usd: 0.3 },
    ]);
    expect(report.cost.perMergedPrUsd).toBe(3.15);
  });

  it("says per-task cost is not recorded rather than guessing it", () => {
    expect(report.cost.perTaskRecorded).toBe(false);
    expect(report.rows.tasks.every((t) => t.costUsd === null)).toBe(true);
    expect(report.cost.notes).toContain(PER_TASK_NOT_RECORDED);
  });
});

describe("buildReport --since", () => {
  const { state, events } = reportHistory();
  const report = buildReport({ state, events, since: SINCE, now: NOW });

  it("counts only what happened from that time on", () => {
    expect(report.tasks).toEqual({ done: 0, readyForYou: 1, inChecks: 1, open: 0, total: 2 });
    expect(report.pullRequests).toEqual({ opened: 2, merged: 0 });
    expect(report.checks.find((c) => c.gate === "qa")).toMatchObject({ tasks: 1, passedFirstTime: 0, sentBack: 1 });
    expect(report.decisions).toEqual({ answered: 1, dismissed: 1, plansStarted: 0, plansChanged: 0, waiting: 1 });
  });

  it("counts only the spend that grew in the period", () => {
    expect(report.cost.totalUsd).toBe(1.5);
    expect(report.cost.byAgent.find((a) => a.id === "ada")?.usd).toBe(0);
    expect(report.cost.perMergedPrUsd).toBeNull();
  });
});

describe("buildReport with only the saved state", () => {
  it("falls back to the agents' totals, and doesn't call a pass after changes a first-time pass", () => {
    const { state } = reportHistory();
    const report = buildReport({ state, events: [], since: null, now: NOW });
    expect(report.hasHistory).toBe(false);
    expect(report.cost.totalUsd).toBe(3.15);
    // Task 1's last review approved it after one ask for changes (changesAsked 1).
    expect(report.checks.find((c) => c.gate === "review")).toMatchObject({ tasks: 2, passedFirstTime: 1 });
  });

  it("says cost since a date can't be known without the event log", () => {
    const { state } = reportHistory();
    const report = buildReport({ state, events: [], since: SINCE, now: NOW });
    expect(report.cost.totalUsd).toBeNull();
    expect(formatReport(report)).toContain("Not known for this period.");
  });
});

describe("buildReport with cost per task recorded", () => {
  it("reads a task's own cost when Cubicle saved one", () => {
    const { state, events } = reportHistory();
    const priced = { ...state, tasks: state.tasks.map((t) => (t.id === "task_1" ? ({ ...t, costUsd: 1.6 } as Task) : t)) };
    const report = buildReport({ state: priced, events, since: null, now: NOW });
    expect(report.cost.perTaskRecorded).toBe(true);
    expect(report.cost.recordedPerMergedPrUsd).toBe(1.6);
    expect(report.rows.tasks.find((t) => t.id === "task_1")?.costUsd).toBe(1.6);
    expect(report.cost.notes).not.toContain(PER_TASK_NOT_RECORDED);
    expect(formatReport(report)).toContain(`$1.60     ${TITLE_COMMA}`);
  });
});

describe("formatReport", () => {
  it("prints a short plain-text summary", () => {
    const { state, events } = reportHistory();
    const text = formatReport(buildReport({ state, events, since: null, now: NOW }));
    expect(text).toContain("Cubicle report: shop\nAll time, up to 2026-11-06 00:00 UTC");
    expect(text).toContain(line("Done (merged)", "1"));
    expect(text).toContain(line("QA", "1 of 2 tasks passed first time, 1 sent back (1 time)"));
    expect(text).toContain(`${line("Review", "1 of 2 tasks passed first time, 1 sent back (1 time)")}\n${line("", "Findings: 1 required, 1 optional, 1 nit")}`);
    expect(text).toContain(line("Runs", "3 (2 passed, 1 failed)"));
    expect(text).toContain(line("Plans changed", "1"));
    expect(text).toContain(line("Total", "$3.15"));
    expect(text).toContain(line("Builders", "$2.00"));
    expect(text).toContain(line("Security auditor", "$0.10"));
    expect(text).toContain(line("Per merged PR", "$3.15 (all spend / 1 merged PR)"));
    expect(text).toContain(PER_TASK_NOT_RECORDED);
  });

  it("names the period when --since is given", () => {
    const { state, events } = reportHistory();
    expect(formatReport(buildReport({ state, events, since: SINCE, now: NOW }))).toContain("From 2026-11-03 12:00 UTC to 2026-11-06 00:00 UTC");
  });

  it("says so when nothing has happened yet", () => {
    const text = formatReport(buildReport({ state: { repoName: "empty" }, events: [], since: null, now: NOW }));
    expect(text).toContain("No check has given a verdict yet.");
    expect(text).toContain(line("Total", "$0.00"));
    expect(text).toContain("no PRs merged");
  });
});

describe("reportCsvFiles", () => {
  const { state, events } = reportHistory();
  const files = reportCsvFiles(buildReport({ state, events, since: null, now: NOW }));
  const file = (name: string) => files.find((f) => f.name === name)!.content;

  it("writes one file each for tasks, checks, findings, decisions and costs", () => {
    expect(files.map((f) => f.name)).toEqual(["tasks.csv", "checks.csv", "findings.csv", "decisions.csv", "costs.csv"]);
    for (const f of files) expect(f.content.endsWith("\r\n")).toBe(true);
  });

  it("keeps a title with a comma and one with quotes whole", () => {
    expect(file("tasks.csv")).toContain(`task_1,"${TITLE_COMMA}",done,Ada,`);
    expect(file("tasks.csv")).toContain(`task_2,"Fix the ""Save"" button",review,Linus,`);
    expect(file("findings.csv")).toContain(`"Toggle state isn't saved, so ""dark"" resets on reload"`);
  });

  it("marks per-task cost as not recorded, and gives dates in ISO 8601", () => {
    expect(file("costs.csv")).toContain(`task,task_2,"Fix the ""Save"" button",,,not recorded\r\n`);
    expect(file("costs.csv")).toContain("total,,All spend,,3.15,\r\n");
    expect(file("decisions.csv")).toContain("ask_plan2,Grace,plan,Here's my plan: 4 tasks. Start it?,Start,plan started,2026-11-01T03:00:00.000Z,2026-11-01T04:00:00.000Z\r\n");
    expect(TITLE_QUOTES).toContain('"');
  });
});
