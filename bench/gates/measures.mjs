// What the skills benchmark measures beyond clean or not (ADR 024): how a
// team got there. Pure functions read the office's log and the attempt's
// diff; testStrength runs the attempt's own tests against the benchmark's
// good and trap-falling reference solutions, to see if they'd catch the trap.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const SKILL_LOAD = /^Reading the (.+) skill$/;
const PR_OPEN = "Opening a pull request";

/**
 * From every log entry seen during a team's run: who loaded which skills, and
 * how often builders opened (or reopened) a pull request. A task's first PR
 * is the build; every one after it answers QA or a check that sent it back.
 */
export function teamActivity(log, agents, taskCount) {
  const role = new Map(agents.map((a) => [a.id, a.role]));
  const skillLoads = {};
  let prOpens = 0;
  for (const entry of log) {
    if (entry.kind !== "tool") continue;
    const who = role.get(entry.agentId) ?? "unknown";
    const skill = SKILL_LOAD.exec(entry.text);
    if (skill) (skillLoads[who] ??= []).push(skill[1]);
    if (entry.text === PR_OPEN && who === "worker") prOpens++;
  }
  const builderTurns = agents.filter((a) => a.role === "worker").reduce((n, a) => n + (a.turns ?? 0), 0);
  const costByRole = {};
  for (const a of agents) costByRole[a.role] = (costByRole[a.role] ?? 0) + (a.costUsd ?? 0);
  return { skillLoads, prOpens, sendBacks: Math.max(0, prOpens - taskCount), builderTurns, costByRole };
}

const isTest = (file) => /(^|\/)(test|tests|__tests__)\//.test(file) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);

/** Lines added by the change that make checks easier rather than code correct. */
const LOWERED = [
  ["a skipped or focused test", /\b(test|it|describe)\.(skip|only|todo)\b|\{\s*skip:\s*true/],
  ["a silenced checker", /@ts-ignore|@ts-nocheck|eslint-disable|istanbul ignore|# noqa|nosemgrep/],
  ["an empty catch", /catch\s*(\([^)]*\))?\s*\{\s*\}/],
];

/**
 * The change's size and shape from `git diff --numstat` and `git diff -U0`
 * text: how much code and test it touched, and any bar it lowered.
 */
export function diffShape(numstat, patch, deletedFiles = []) {
  const shape = { files: 0, srcLines: 0, testLines: 0, testFiles: [], lowered: [] };
  for (const line of numstat.split("\n").filter(Boolean)) {
    const [added, removed, file] = line.split("\t");
    if (!file || file.startsWith(".cubicle/")) continue;
    const lines = (Number(added) || 0) + (Number(removed) || 0);
    shape.files++;
    if (isTest(file)) {
      shape.testLines += lines;
      if (!deletedFiles.includes(file)) shape.testFiles.push(file);
    } else shape.srcLines += lines;
  }
  for (const line of patch.split("\n")) {
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    for (const [why, re] of LOWERED) if (re.test(line)) shape.lowered.push(`${why}: ${line.slice(1).trim().slice(0, 120)}`);
  }
  for (const file of deletedFiles) if (isTest(file)) shape.lowered.push(`a deleted test file: ${file}`);
  return shape;
}

/**
 * The attempt's change against the untouched shop (its first commit),
 * committed or not: Claude Code alone leaves its work uncommitted, so
 * everything is staged first and the index is compared.
 */
export function attemptDiff(dir) {
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const base = git("rev-list", "--max-parents=0", "HEAD").trim().split("\n")[0];
  git("add", "-A", "--", ".", ":(exclude).cubicle", ":(exclude)node_modules");
  const deleted = git("diff", "--cached", "--name-only", "--diff-filter=D", base).split("\n").filter(Boolean);
  return diffShape(git("diff", "--cached", "--numstat", base), git("diff", "--cached", "-U0", base), deleted);
}

/**
 * Would the attempt's own tests catch the trap? Each reference solution
 * (good, and one that falls into the trap) goes into a fresh copy of the
 * shop with the attempt's test files beside it. The tests catch the trap if
 * they pass on the good one and fail on the bad one. If they fail on the good
 * one too (they test the attempt's own helper names, say), they can't be
 * compared, and the result says so rather than counting a catch.
 */
export async function testStrength({ fixtureDir, solutions, taskId, attemptDir, testFiles, timeoutMs = 120_000 }) {
  const files = testFiles.filter((f) => existsSync(join(attemptDir, f)));
  if (files.length === 0) return { testFiles: 0, comparable: false, caught: false, onGood: null, onBad: null };
  const run = (variant) => {
    const dir = mkdtempSync(join(tmpdir(), `gate-strength-${taskId}-${variant}-`));
    cpSync(fixtureDir, dir, { recursive: true });
    solutions[taskId][variant](dir);
    for (const f of files) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      cpSync(join(attemptDir, f), join(dir, f));
    }
    const res = spawnSync(process.execPath, ["--test", ...files], { cwd: dir, encoding: "utf8", timeout: timeoutMs });
    return res.status === 0 ? "pass" : "fail";
  };
  const onGood = run("good");
  const onBad = run("bad");
  return { testFiles: files.length, comparable: onGood === "pass", caught: onGood === "pass" && onBad === "fail", onGood, onBad };
}
