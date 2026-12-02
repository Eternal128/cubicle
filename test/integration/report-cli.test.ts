// Runs the real `cubicle report` against a temp folder holding saved state
// and an event log, as Cubicle leaves them in .cubicle/. No team starts, and
// nothing goes over the network.
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Report } from "../../src/server/core/report.js";
import { reportHistory, TITLE_COMMA } from "../fixtures/report-history.js";

let repo: string;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "cubicle-report-"));
  const { state, events } = reportHistory();
  mkdirSync(join(repo, ".cubicle"));
  writeFileSync(join(repo, ".cubicle", "state.json"), JSON.stringify(state, null, 2));
  // A last line cut short, as if Cubicle was writing it when the report ran.
  const lines = [...events.map((e) => JSON.stringify(e)), '{"at": 17'];
  writeFileSync(join(repo, ".cubicle", "events.jsonl"), `${lines.join("\n")}\n`);
});

afterAll(() => rmSync(repo, { recursive: true, force: true }));

function cubicle(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, ["--import", "tsx", "src/server/cli.ts", ...args], (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code ?? 1) : 0, stdout, stderr }),
    );
  });
}

describe("cubicle report", () => {
  it("prints the report for the repo's saved history", async () => {
    const { code, stdout } = await cubicle(["report", "--repo", repo]);
    expect(code).toBe(0);
    expect(stdout).toContain("Cubicle report: shop");
    expect(stdout).toMatch(/ {2}Opened +3\n/);
    expect(stdout).toMatch(/ {2}QA +1 of 2 tasks passed first time, 1 sent back \(1 time\)\n/);
    expect(stdout).toMatch(/ {2}Total +\$3\.15\n/);
    expect(stdout).toContain("Per-task cost: not recorded.");
    expect(stdout).toContain("Skipped 1 line(s) of .cubicle/events.jsonl that couldn't be read.");
  }, 30_000);

  it("--json prints only JSON on stdout, and --since narrows it", async () => {
    const { code, stdout, stderr } = await cubicle(["report", "--repo", repo, "--json", "--since", "2026-11-03T12:00:00Z"]);
    expect(code).toBe(0);
    const report = JSON.parse(stdout) as Report;
    expect(report.since).toBe(Date.UTC(2026, 10, 3, 12));
    expect(report.cost.totalUsd).toBe(1.5);
    expect(report.pullRequests).toEqual({ opened: 2, merged: 0 });
    expect(stderr).toContain("Skipped 1 line(s)");
  }, 30_000);

  it("--csv writes the audit export, readable only by you", async () => {
    const out = join(repo, "audit");
    const { code, stdout } = await cubicle(["report", "--repo", repo, "--csv", out]);
    expect(code).toBe(0);
    expect(stdout).toContain(`Wrote 5 CSV files to ${out}: tasks.csv, checks.csv, findings.csv, decisions.csv, costs.csv.`);
    expect(readdirSync(out).sort()).toEqual(["checks.csv", "costs.csv", "decisions.csv", "findings.csv", "tasks.csv"]);
    expect(readFileSync(join(out, "tasks.csv"), "utf8")).toContain(`"${TITLE_COMMA}"`);
    if (process.platform !== "win32") expect(statSync(join(out, "tasks.csv")).mode & 0o077).toBe(0);
  }, 30_000);

  it("says what to do when there's no saved state", async () => {
    const empty = mkdtempSync(join(tmpdir(), "cubicle-report-empty-"));
    try {
      const { code, stderr } = await cubicle(["report", "--repo", empty]);
      expect(code).toBe(1);
      expect(stderr).toContain("There is no saved Cubicle state in");
      expect(stderr).toContain("Start Cubicle in this repo first");
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  }, 30_000);

  it("refuses a date it can't read", async () => {
    const { code, stderr } = await cubicle(["report", "--repo", repo, "--since", "last tuesday"]);
    expect(code).toBe(1);
    expect(stderr).toContain('--since needs a date like 2026-11-01');
  }, 30_000);
});
