// What the skills benchmark measures beyond clean or not (ADR 024): how a
// team got there. Pure functions read the office's log and the attempt's
// diff. mutationScore breaks the attempt's own new code in small ways and
// counts how often its tests notice; testStrength runs its tests against the
// benchmark's good and trap-falling reference solutions, when they can be.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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

// ---- Mutation score: do the attempt's own tests notice its code breaking? ----

/**
 * Small breaks to try on a line of code, in order. Comparison and number
 * changes are skipped on lines with a string in them, where they'd mostly
 * edit text (an HTML tag, a message) rather than logic.
 */
const MUTATORS = [
  ["=== to !==", /===/, "!=="],
  ["!== to ===", /!==/, "==="],
  ["&& to ||", /&&/, "||"],
  ["|| to &&", /\|\|/, "&&"],
  ["true to false", /\btrue\b/, "false"],
  ["false to true", /\bfalse\b/, "true"],
  ["<= to <", /<=/, "<", { noStrings: true }],
  [">= to >", />=/, ">", { noStrings: true }],
  ["< to <=", /(?<![<=])<(?![=<])/, "<=", { noStrings: true }],
  ["> to >=", /(?<![>=-])>(?![=>])/, ">=", { noStrings: true }],
  ["a number + 1", /\b(\d+)\b/, (_, n) => String(Number(n) + 1), { noStrings: true }],
];

/** A statement worth deleting: an assignment or a call, not a declaration, a return or a brace. */
const DELETABLE = /^(?!(const|let|var|return|import|export|function|class|async|await|if|else|for|while|switch|case|try|catch|throw)\b)[\w$.[\]]+.*;\s*$/;

/** The lines a change added to each file, by their new line numbers, from `git diff -U0` text. */
export function addedLines(patch) {
  const added = {};
  let file = null;
  let line = 0;
  for (const text of patch.split("\n")) {
    if (text.startsWith("+++ ")) file = text.startsWith("+++ b/") ? text.slice(6) : null;
    else if (text.startsWith("@@")) line = Number(/\+(\d+)/.exec(text)?.[1] ?? 0);
    else if (file && text.startsWith("+")) (added[file] ??= []).push({ line: line++, text: text.slice(1) });
  }
  return added;
}

/** Every mutant for these added lines: { file, line, what, from, to }. Pure, so it can be tested. */
export function mutantsFor(added) {
  const mutants = [];
  for (const [file, lines] of Object.entries(added)) {
    if (isTest(file) || !/\.[cm]?[jt]sx?$/.test(file)) continue;
    for (const { line, text } of lines) {
      const code = text.trim();
      if (!code || code.startsWith("//") || code.startsWith("*") || code.startsWith("/*") || /^import\b/.test(code)) continue;
      const strings = /["'`]/.test(code);
      const mutator = MUTATORS.find(([, re, , opts]) => re.test(text) && !(opts?.noStrings && strings));
      if (mutator) mutants.push({ file, line, what: mutator[0], from: text, to: text.replace(mutator[1], mutator[2]) });
      if (DELETABLE.test(code)) mutants.push({ file, line, what: "delete the line", from: text, to: "" });
    }
  }
  return mutants;
}

/** Up to `limit` mutants, spread evenly over the change, so a long change isn't judged by its first lines. */
export function sample(mutants, limit) {
  if (mutants.length <= limit) return mutants;
  return Array.from({ length: limit }, (_, i) => mutants[Math.floor((i * mutants.length) / limit)]);
}

function runTests(dir, timeoutMs) {
  return spawnSync(process.execPath, ["--test"], { cwd: dir, encoding: "utf8", timeout: timeoutMs }).status === 0;
}

/**
 * The attempt's mutation score: each mutant is one small break in a line the
 * change added, made in a copy of the attempt, and the attempt's whole test
 * suite runs against it. Killed: a test failed. A suite that fails before any
 * break can't be scored.
 */
export function mutationScore(attemptDir, { limit = 20, timeoutMs = 60_000 } = {}) {
  const git = (...args) => execFileSync("git", args, { cwd: attemptDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const base = git("rev-list", "--max-parents=0", "HEAD").trim().split("\n")[0];
  const mutants = sample(mutantsFor(addedLines(git("diff", "--cached", "-U0", base))), limit);
  const copy = () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-mutant-"));
    cpSync(attemptDir, dir, { recursive: true, filter: (src) => !/[/\\](\.git|node_modules|\.cubicle)$/.test(src) });
    return dir;
  };
  if (mutants.length === 0) return { mutants: 0, killed: 0, score: null, baseline: null, survived: [] };
  if (!runTests(copy(), timeoutMs)) return { mutants: mutants.length, killed: 0, score: null, baseline: "fail", survived: [] };
  const survived = [];
  let killed = 0;
  for (const m of mutants) {
    const dir = copy();
    const path = join(dir, m.file);
    const lines = readFileSync(path, "utf8").split("\n");
    if (lines[m.line - 1] !== m.from) continue; // the file moved on under us; skip rather than guess
    lines[m.line - 1] = m.to;
    writeFileSync(path, lines.join("\n"));
    if (runTests(dir, timeoutMs)) survived.push(`${m.file}:${m.line} ${m.what}`);
    else killed++;
  }
  const tried = killed + survived.length;
  return { mutants: tried, killed, score: tried ? killed / tried : null, baseline: "pass", survived };
}
