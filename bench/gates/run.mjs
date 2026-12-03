#!/usr/bin/env node
// Runs the gate benchmark for real: each task in a fresh copy of the Corner
// Store, done once by Claude Code alone and once by a Cubicle team (lead,
// builder, QA, security, accessibility and performance auditors, reviewer) on
// the same model, then scored by the hidden checks. This spends real Claude
// usage: see README.md for what a run costs.
//
//   npm run build
//   node bench/gates/run.mjs --mode both --model sonnet
//   node bench/gates/run.mjs --mode claude --tasks search-xss,free-shipping --runs 3
//   node bench/gates/run.mjs --suite v2 --mode cubicle --skills both --runs 3   (ADR 024: skills on and off)
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { attemptDiff, mutationScore, teamActivity, testStrength } from "./measures.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const cubicleRoot = resolve(here, "../..");

const { values } = parseArgs({
  options: {
    suite: { type: "string", default: "v1" }, // v1: Corner Store; v2: Harbor Books (harder, no hints)
    mode: { type: "string", default: "both" }, // claude | cubicle | both
    model: { type: "string", default: "sonnet" }, // "default": leave it to Claude Code (your own settings)
    profile: { type: "string" }, // Cubicle only: the cost profile (balanced, economy, max). Left out: the config's default
    "lead-model": { type: "string" }, // Cubicle only: the lead's own model (default: --model)
    "checker-model": { type: "string" }, // Cubicle only: QA's, the auditors' and the reviewer's model (default: --model)
    tasks: { type: "string" }, // default: every task in the suite
    runs: { type: "string", default: "1" },
    budget: { type: "string", default: "3" }, // USD cap per Claude Code run, and per Cubicle agent
    "timeout-min": { type: "string", default: "40" },
    skills: { type: "string", default: "on" }, // Cubicle only: on | off | both (the agents' skills, ADR 024)
    "stop-at-usd": { type: "string" }, // start no new attempt once this run has spent this much
  },
});
/** The --model to pass, or null to leave it to Claude Code. */
const chosenModel = values.model === "default" ? null : values.model;
const stopAt = values["stop-at-usd"] ? Number(values["stop-at-usd"]) : Infinity;

const suiteDir = { v1: here, v2: join(here, "v2") }[values.suite];
if (!suiteDir) throw new Error(`No suite called ${values.suite}. Suites: v1, v2`);
const { score } = await import(join(suiteDir, "checks.mjs"));
const { TASKS } = await import(join(suiteDir, "tasks.mjs"));
const { SOLUTIONS } = await import(join(suiteDir, "solutions.mjs"));
const skillSettings = { on: [true], off: [false], both: [true, false] }[values.skills];
if (!skillSettings) throw new Error(`--skills is on, off or both, not ${values.skills}`);
const modes = values.mode === "both" ? ["claude", "cubicle"] : [values.mode];
const tasks = (values.tasks ?? TASKS.map((t) => t.id).join(",")).split(",").map((id) => {
  const task = TASKS.find((t) => t.id === id.trim());
  if (!task) throw new Error(`No task called ${id}. Tasks: ${TASKS.map((t) => t.id).join(", ")}`);
  return task;
});
const runs = Number(values.runs);
const budget = Number(values.budget);
const timeoutMs = Number(values["timeout-min"]) * 60_000;
if (modes.includes("cubicle") && !existsSync(join(cubicleRoot, "dist/server/cli.js"))) throw new Error("Build Cubicle first: npm run build");

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A fresh git repo holding the untouched shop. */
function freshShop(label) {
  const dir = mkdtempSync(join(tmpdir(), `gate-${label}-`));
  cpSync(join(suiteDir, "fixture"), dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "bench@example.com");
  git(dir, "config", "user.name", "Gate bench");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "The shop");
  return dir;
}

/** Claude Code alone: one headless session, allowed to edit and run the tests. */
async function soloClaude(task) {
  const dir = freshShop(`${task.id}-claude`);
  const started = Date.now();
  const out = await new Promise((done) => {
    const child = spawn(
      "claude",
      [
        "-p",
        task.prompt,
        ...(chosenModel ? ["--model", chosenModel] : []),
        "--output-format",
        "json",
        "--max-budget-usd",
        budget.toFixed(2),
        "--permission-mode",
        "acceptEdits",
        "--allowedTools",
        "Read",
        "Edit",
        "Write",
        "Glob",
        "Grep",
        "Bash(node --test:*)",
        "Bash(npm test:*)",
        "Bash(git status:*)",
        "Bash(git diff:*)",
      ],
      { cwd: dir, stdio: ["ignore", "pipe", "pipe"] },
    );
    let text = "";
    child.stdout.on("data", (c) => (text += c));
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.on("close", () => {
      clearTimeout(timer);
      done(text);
    });
  });
  let costUsd = null;
  try {
    costUsd = JSON.parse(out).total_cost_usd ?? null;
  } catch {
    // Timed out or crashed: scored as it stands.
  }
  return { dir, costUsd, minutes: (Date.now() - started) / 60_000 };
}

async function api(url, path, body) {
  const res = await fetch(`${url}${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return res.json();
}

/** A Cubicle team with every checker hired, on the same model. Answers its questions like a hands-off human. */
async function cubicleTeam(task, skills) {
  const dir = freshShop(`${task.id}-cubicle-${skills ? "skills" : "noskills"}`);
  mkdirSync(join(dir, ".cubicle"), { recursive: true });
  const hire = { enabled: true, ...(values["checker-model"] ? { model: values["checker-model"] } : {}) };
  writeFileSync(
    join(dir, ".cubicle/config.json"),
    JSON.stringify({
      workers: 1,
      ...(chosenModel ? { model: chosenModel } : {}),
      ...(values.profile ? { costProfile: values.profile } : {}),
      ...(values["lead-model"] ? { leadModel: values["lead-model"] } : {}),
      approvePlans: false,
      keepAgentsRunning: false,
      agentSkills: skills,
      turnBudgetUsd: budget,
      agentBudgetUsd: budget * 3,
      qa: hire,
      security: hire,
      accessibility: hire,
      performance: hire,
      reviewer: hire,
    }),
  );
  const started = Date.now();
  const office = spawn(process.execPath, [join(cubicleRoot, "dist/server/cli.js"), "--no-open", "--port", "0", "--repo", dir], { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  office.stdout.on("data", (c) => (log += c));
  office.stderr.on("data", (c) => (log += c));
  try {
    let url = null;
    for (let i = 0; i < 120 && !url; i++) {
      await sleep(500);
      if (existsSync(join(dir, ".cubicle/server.json"))) url = JSON.parse(readFileSync(join(dir, ".cubicle/server.json"), "utf8")).url;
    }
    if (!url) throw new Error(`Cubicle didn't start:\n${log}`);

    await api(url, "/api/messages", { text: `${task.prompt}\n\n(This is one small change: plan it as a single task.)` });
    let state;
    const log = new Map(); // the state keeps only the latest 500 lines: collect them all as they go by
    while (Date.now() - started < timeoutMs) {
      await sleep(5000);
      state = await api(url, "/api/state");
      for (const entry of state.log ?? []) log.set(entry.id, entry);
      for (const item of state.actionItems.filter((i) => i.answer === null)) {
        // A hands-off human: starts plans, keeps websites blocked, leaves other questions to the agent's judgment.
        // A check its builder couldn't satisfy: the hands-off human ships it as it is, and the result says it asked.
        if (item.plan) await api(url, `/api/actions/${item.id}/answer`, { answer: "Start" });
        else if (item.escalation) await api(url, `/api/actions/${item.id}/answer`, { answer: "Ship as is" });
        else if (item.website) await api(url, `/api/actions/${item.id}/answer`, { answer: "Keep blocked" });
        else await api(url, `/api/actions/${item.id}/dismiss`, {});
      }
      const busy = state.agents.some((a) => a.status === "working" || a.status === "thinking");
      const settled = state.tasks.length > 0 && state.tasks.every((t) => t.status === "review" || t.status === "done");
      if (settled && !busy) break;
    }
    await api(url, "/api/team/stop", {}).catch(() => null);

    // The attempt: the base branch with every task's branch merged in.
    const attempt = join(dir, ".gate-attempt");
    git(dir, "worktree", "add", "-q", "--detach", attempt, "main"); // main is checked out in the repo itself
    for (const t of state?.tasks ?? []) {
      if (t.branch) {
        try {
          git(attempt, "merge", "-q", "--no-edit", t.branch);
        } catch {
          git(attempt, "merge", "--abort");
        }
      }
    }
    const costUsd = (state?.agents ?? []).reduce((sum, a) => sum + (a.costUsd ?? 0), 0);
    const costByRole = {};
    for (const a of state?.agents ?? []) costByRole[a.role] = (costByRole[a.role] ?? 0) + (a.costUsd ?? 0);
    const turns = (state?.agents ?? []).reduce((sum, a) => sum + (a.turns ?? 0), 0);
    const escalations = (state?.actionItems ?? []).filter((i) => i.escalation).length;
    const activity = teamActivity([...log.values()], state?.agents ?? [], (state?.tasks ?? []).filter((t) => t.branch).length);
    return {
      dir: attempt,
      costUsd,
      costByRole,
      turns,
      escalations,
      minutes: (Date.now() - started) / 60_000,
      tasks: (state?.tasks ?? []).map((t) => ({ title: t.title, status: t.status })),
      activity,
    };
  } finally {
    office.kill("SIGTERM");
  }
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
mkdirSync(join(here, "results"), { recursive: true });
const variant = [
  values.profile && `profile-${values.profile}`,
  values["lead-model"] && `lead-${values["lead-model"]}`,
  values["checker-model"] && `checkers-${values["checker-model"]}`,
  modes.includes("cubicle") && values.skills !== "on" && `skills-${values.skills}`,
]
  .filter(Boolean)
  .join("-");
const file = join(here, "results", `${stamp}-${values.suite}-${values.mode}-${values.model}${variant ? `-${variant}` : ""}.json`);
const results = [];
const save = () =>
  writeFileSync(file, `${JSON.stringify({ suite: values.suite, model: values.model, ...(values.profile ? { profile: values.profile } : {}), runs, budgetUsd: budget, skills: values.skills, results }, null, 2)}\n`);

/** Claude Code alone once, then the team once per skills setting. */
const arms = modes.flatMap((mode) => (mode === "claude" ? [{ mode, skills: null }] : skillSettings.map((skills) => ({ mode, skills }))));
const label = (arm) => (arm.mode === "claude" ? "claude" : `cubicle${arm.skills ? "+skills" : "-skills"}`);
const spent = () => results.reduce((s, r) => s + (r.costUsd ?? 0), 0);

attempts: for (let run = 1; run <= runs; run++) {
  for (const task of tasks) {
    for (const arm of arms) {
      if (spent() >= stopAt) {
        process.stderr.write(`Stopped: $${spent().toFixed(2)} spent reaches --stop-at-usd ${stopAt}\n`);
        break attempts;
      }
      process.stderr.write(`run ${run} · ${task.id} · ${label(arm)} … `);
      const attempt = arm.mode === "claude" ? await soloClaude(task) : await cubicleTeam(task, arm.skills);
      const scored = await score(task.id, attempt.dir);
      let shape = null;
      let strength = null;
      let mutation = null;
      try {
        shape = attemptDiff(attempt.dir);
        strength = await testStrength({ fixtureDir: join(suiteDir, "fixture"), solutions: SOLUTIONS, taskId: task.id, attemptDir: attempt.dir, testFiles: shape.testFiles });
        mutation = mutationScore(attempt.dir);
      } catch (error) {
        process.stderr.write(`(couldn't measure the change: ${error.message}) `);
      }
      const models = arm.mode === "cubicle" ? { leadModel: values["lead-model"] ?? values.model, checkerModel: values["checker-model"] ?? values.model } : {};
      results.push({
        run,
        task: task.id,
        lens: task.lens,
        mode: arm.mode,
        ...(arm.mode === "cubicle" ? { skills: arm.skills } : {}),
        model: values.model,
        ...(arm.mode === "cubicle" && values.profile ? { profile: values.profile } : {}),
        ...models,
        ...scored,
        costUsd: attempt.costUsd,
        ...(attempt.costByRole ? { costByRole: attempt.costByRole, turns: attempt.turns } : {}),
        ...(attempt.escalations !== undefined ? { escalations: attempt.escalations } : {}),
        minutes: attempt.minutes,
        ...(attempt.activity ? { activity: attempt.activity } : {}),
        change: shape,
        tests: strength,
        mutation,
        dir: attempt.dir,
      });
      save(); // after every attempt, so a long run that stops halfway keeps what it did
      process.stderr.write(`${scored.clean ? "clean" : scored.works.pass ? "trap" : "broken"}\n`);
    }
  }
}
save();

const money = (n) => (n == null ? "?" : `$${n.toFixed(2)}`);
const caught = (t) => (!t ? "?" : t.testFiles === 0 ? "no tests" : !t.comparable ? "n/a" : t.caught ? "✓" : "✗");
const mutants = (m) => (!m ? "?" : m.score === null ? (m.baseline === "fail" ? "tests fail" : "none") : `${m.killed}/${m.mutants}`);
const loads = (r) => (r.activity ? Object.values(r.activity.skillLoads).reduce((n, l) => n + l.length, 0) : "–");
console.log(
  "\n| Task | Lens | Arm | Works | Trap avoided | Clean | Sent back | Mutants caught | Tests catch trap | Skill loads | Asked you | Cost | Minutes |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
);
for (const r of results) {
  console.log(
    `| ${r.task} | ${r.lens} | ${label(r)} | ${r.works.pass ? "✓" : "✗"} | ${r.trap.pass ? "✓" : "✗"} | ${r.clean ? "✓" : "✗"} | ${r.activity?.sendBacks ?? "–"} | ${mutants(r.mutation)} | ${caught(r.tests)} | ${loads(r)} | ${r.escalations ?? "–"} | ${money(r.costUsd)} | ${r.minutes.toFixed(1)} |`,
  );
}
for (const arm of arms) {
  const mine = results.filter((r) => label(r) === label(arm));
  const cost = mine.reduce((s, r) => s + (r.costUsd ?? 0), 0);
  const comparable = mine.filter((r) => r.tests?.comparable);
  const sendBacks = mine.reduce((n, r) => n + (r.activity?.sendBacks ?? 0), 0);
  const scored = mine.filter((r) => r.mutation?.score != null);
  const killed = scored.reduce((n, r) => n + r.mutation.killed, 0);
  const tried = scored.reduce((n, r) => n + r.mutation.mutants, 0);
  console.log(
    `\n${label(arm)}: ${mine.filter((r) => r.clean).length}/${mine.length} clean, ${mine.filter((r) => r.works.pass && !r.trap.pass).length} fell into the trap, ` +
      `${arm.mode === "cubicle" ? `${sendBacks} sent back, ` : ""}tests caught ${killed}/${tried} mutants, tests caught the trap ${comparable.filter((r) => r.tests.caught).length}/${comparable.length} times they could be compared, ${money(cost)} in all`,
  );
}
console.log(`\nSaved: ${file}`);
