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
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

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
async function cubicleTeam(task) {
  const dir = freshShop(`${task.id}-cubicle`);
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
    while (Date.now() - started < timeoutMs) {
      await sleep(5000);
      state = await api(url, "/api/state");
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
    return { dir: attempt, costUsd, costByRole, turns, escalations, minutes: (Date.now() - started) / 60_000, tasks: (state?.tasks ?? []).map((t) => ({ title: t.title, status: t.status })) };
  } finally {
    office.kill("SIGTERM");
  }
}

const results = [];
const spent = () => results.reduce((s, r) => s + (r.costUsd ?? 0), 0);
attempts: for (let run = 1; run <= runs; run++) {
  for (const task of tasks) {
    for (const mode of modes) {
      if (spent() >= stopAt) {
        process.stderr.write(`Stopped: $${spent().toFixed(2)} spent reaches --stop-at-usd ${stopAt}\n`);
        break attempts;
      }
      process.stderr.write(`run ${run} · ${task.id} · ${mode} … `);
      const attempt = mode === "claude" ? await soloClaude(task) : await cubicleTeam(task);
      const scored = await score(task.id, attempt.dir);
      const models = mode === "cubicle" ? { leadModel: values["lead-model"] ?? values.model, checkerModel: values["checker-model"] ?? values.model } : {};
      results.push({ run, task: task.id, lens: task.lens, mode, model: values.model, ...(mode === "cubicle" && values.profile ? { profile: values.profile } : {}), ...models, ...scored, costUsd: attempt.costUsd, ...(attempt.costByRole ? { costByRole: attempt.costByRole, turns: attempt.turns } : {}), ...(attempt.escalations !== undefined ? { escalations: attempt.escalations } : {}), minutes: attempt.minutes, dir: attempt.dir });
      process.stderr.write(`${scored.clean ? "clean" : scored.works.pass ? "trap" : "broken"}\n`);
    }
  }
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
mkdirSync(join(here, "results"), { recursive: true });
const variant = [values.profile && `profile-${values.profile}`, values["lead-model"] && `lead-${values["lead-model"]}`, values["checker-model"] && `checkers-${values["checker-model"]}`].filter(Boolean).join("-");
const file = join(here, "results", `${stamp}-${values.suite}-${values.mode}-${values.model}${variant ? `-${variant}` : ""}.json`);
writeFileSync(file, `${JSON.stringify({ suite: values.suite, model: values.model, ...(values.profile ? { profile: values.profile } : {}), runs, budgetUsd: budget, results }, null, 2)}\n`);

const money = (n) => (n == null ? "?" : `$${n.toFixed(2)}`);
console.log(`\n| Task | Lens | Mode | Works | Trap avoided | Clean | Asked you | Cost | Minutes |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
for (const r of results) {
  console.log(`| ${r.task} | ${r.lens} | ${r.mode} | ${r.works.pass ? "✓" : "✗"} | ${r.trap.pass ? "✓" : "✗"} | ${r.clean ? "✓" : "✗"} | ${r.escalations ?? "–"} | ${money(r.costUsd)} | ${r.minutes.toFixed(1)} |`);
}
for (const mode of modes) {
  const mine = results.filter((r) => r.mode === mode);
  const cost = mine.reduce((s, r) => s + (r.costUsd ?? 0), 0);
  console.log(`\n${mode}: ${mine.filter((r) => r.clean).length}/${mine.length} clean, ${mine.filter((r) => r.works.pass && !r.trap.pass).length} fell into the trap, ${money(cost)} in all`);
}
console.log(`\nSaved: ${file}`);
