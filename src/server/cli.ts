#!/usr/bin/env node
// `cubicle`: start the office for the repo you're in, and open it in the browser.
// `cubicle "a request"`: the same, with the team already working on it.
// `cubicle doctor`: check that everything Cubicle needs is installed.
// `cubicle report`: what the team did, what the checks caught, what it cost.
import { execFile, spawn } from "node:child_process";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { type CliCommand, parseCli } from "./cli-args.js";
import { loadConfig } from "./config.js";
import { buildReport, formatReport, reportCsvFiles } from "./core/report.js";
import { readHistory, writeCsvFiles } from "./report-files.js";
import { type CheckOptions, formatChecks, runChecks } from "./doctor.js";
import { realOffice, removeServerFile, writeServerFile } from "./bridge/office.js";
import { createTeamBridge } from "./bridge/team-bridge.js";
import { logError, setLogFile } from "./log.js";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, "..", "..", "package.json"), "utf8")) as { version: string };

const HELP = `cubicle ${pkg.version}
An AI dev team that checks its own work, in an office you can watch.

Usage
  cubicle [options]              Start the office for this repo
  cubicle "<request>" [options]  Start it with the team already on your request
  cubicle --branch <name> "<ticket>"
                                 One ticket, on a branch you name: the whole team
                                 builds it in parts, and it ships as one PR
  cubicle doctor [--repo p]      Check that everything Cubicle needs is ready
  cubicle mcp                    Cubicle's team as tools for your own Claude Code (see below)
  cubicle report [options]       What the team did, what the checks caught, what it cost

Without installing:
  npx cubicle-ai "Add a dark mode toggle"

Use it from Claude Code
  claude mcp add cubicle -- npx -y cubicle-ai mcp
  (installed with npm install -g? then: claude mcp add cubicle -- cubicle mcp)
  Then ask Claude to "have the team add dark mode", or type
  /mcp__cubicle__team add dark mode. Cubicle starts in the background.

Options
  --repo <path>     The repo to work on (default: the current folder)
  --workers <n>     How many workers, 1-8 (default: 2, or .cubicle/config.json)
  --port <n>        Port for the office (default: 4747; the next free one if taken)
  --demo            A simulated team on a made-up repo. No API key, no cost.
  --branch <name>   Ship the request as one ticket on this branch, e.g.
                    feature/PROJ-123-add-retry (made from the base branch,
                    or taken from GitHub if it's already there)
  --no-open         Don't open the browser

Report options
  --since <date>    Only what happened from this date on: 2026-11-01 (UTC)
  --json            Print the whole report as JSON
  --csv <folder>    Also write an audit export: tasks, checks, findings,
                    decisions and costs, one CSV file each

  -v, --version     Print the version
  -h, --help        Show this help

Config
  .cubicle/config.json in your repo: workers, model, turnBudgetUsd,
  agentBudgetUsd, workerAllowedTools, baseBranch.
  Cubicle's own errors are logged to .cubicle/cubicle.log.`;

function openBrowser(url: string) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => undefined).unref();
}

function envNumber(name: string): number | undefined {
  const value = Number(process.env[name]);
  return process.env[name] && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * What the checks need from this repo's config: is the sandbox on, and which
 * agent CLI runs the team? (A broken config is reported when Cubicle starts;
 * the checks assume the defaults.)
 */
function checkOptions(repoDir: string): CheckOptions {
  try {
    const config = loadConfig(repoDir);
    return { sandbox: config.sandbox.enabled, runtime: config.runtime };
  } catch {
    return {};
  }
}

async function doctor(repoDir: string): Promise<boolean> {
  console.log(`\n  Cubicle ${pkg.version}: checking ${repoDir}`);
  const { text, ok } = formatChecks(await runChecks(repoDir, undefined, undefined, checkOptions(repoDir)));
  console.log(text);
  return ok;
}

async function main() {
  const command = parseCli(process.argv.slice(2), process.cwd());
  if (command.kind === "help") return console.log(HELP);
  if (command.kind === "version") return console.log(pkg.version);
  if (command.kind === "mcp") return bridge(command.repoDir);
  if (command.kind === "report") return report(command);
  if (command.kind === "doctor") {
    process.exitCode = (await doctor(command.repoDir)) ? 0 : 1;
    return;
  }
  const { repoDir, demo, port, request, branch } = command;

  if (!demo) {
    const { ok } = formatChecks(await runChecks(repoDir, undefined, undefined, checkOptions(repoDir)));
    if (!ok) {
      await doctor(repoDir);
      throw new Error("Cubicle can't start until the ✗ items are fixed. Or try `cubicle --demo`.");
    }
    setLogFile(join(repoDir, ".cubicle", "cubicle.log"));
  }

  const config = loadConfig(demo ? null : repoDir, { workers: command.workers });
  const webRoot = join(here, "..", "web");
  const app = await createApp({
    config,
    repoDir,
    demo,
    port,
    webRoot: existsSync(join(webRoot, "assets")) ? webRoot : null,
    // Demo pacing; the browser test speeds these up.
    demoStepMs: envNumber("CUBICLE_DEMO_STEP_MS"),
    demoAutoMergeMs: demo ? (envNumber("CUBICLE_DEMO_MERGE_MS") ?? 25_000) : undefined,
    demoReviewMs: demo ? (envNumber("CUBICLE_DEMO_REVIEW_MS") ?? 6_000) : undefined,
  });

  const team = app.store.agents().map((a) => a.name).join(", ");
  const unfinished = app.store.tasksWithStatus("backlog", "spec_ready", "assigned", "in_progress").length;
  console.log(`\n  Cubicle ${pkg.version}${demo ? "  (demo: simulated team, no cost)" : ""}`);
  console.log(`  Repo:   ${app.workspace.repoName}${demo ? "" : `  (${app.workspace.root})`}`);
  console.log(`  Team:   ${team}`);
  // The port the server really took (reading it back from the URL loses port 80).
  console.log(`  Office: ${app.url}${port !== 0 && app.port !== port ? `  (port ${port} was busy)` : ""}`);
  if (app.stateNotice) console.log(`\n  ${app.stateNotice}`);
  if (app.tightened.length > 0) console.log(`\n  Made .cubicle/ private: it holds secrets, and others on this machine could read it.`);
  if (app.withheldEnv.length > 0) {
    const names = app.withheldEnv.length > 6 ? `${app.withheldEnv.slice(0, 6).join(", ")} and ${app.withheldEnv.length - 6} more` : app.withheldEnv.join(", ");
    console.log(`\n  Agents don't get these secret-looking variables from your shell: ${names}.`);
    console.log(`  To give agents one, add its name to "passEnv" in .cubicle/config.json, or set it in Settings → Environment.`);
  }
  if (app.resumed.length > 0) console.log(`\n  Picked back up: ${listNames(app.resumed)} kept working while Cubicle was closed.`);
  if (request) {
    try {
      await app.ask(request, branch ?? undefined);
      console.log(`\n  Asked ${app.store.lead().name}: "${request}"${branch ? ` as one ticket on ${branch}` : ""}. The team is on it; follow along in the office.`);
    } catch (error) {
      console.log(`\n  Couldn't start that ticket: ${(error as Error).message}`);
    }
  } else if (unfinished > 0) {
    console.log(`\n  ${unfinished} unfinished task(s) from last time. Click "Start team" to pick them back up.`);
  }
  console.log("\n  Press Ctrl+C to stop.\n");
  if (command.open) openBrowser(app.url);
  // So `cubicle mcp` (your Claude Code) can find this office.
  if (!demo) writeServerFile(app.workspace.root, { url: app.url, pid: process.pid, instance: app.instance });

  // A bug in one request or turn should be logged, not take the whole team down.
  process.on("unhandledRejection", (reason) => logError("unhandled rejection", reason));
  process.on("uncaughtException", (error) => logError("uncaught exception", error));

  let closing = false;
  const shutdown = async () => {
    if (closing) process.exit(1);
    closing = true;
    const keep = app.keepAgentsRunning();
    const busy = app.orchestrator.busyAgents().map((id) => app.store.agent(id)?.name ?? id);
    if (keep && busy.length > 0) {
      console.log(
        `\n  ${listNames(busy)} ${busy.length === 1 ? "is" : "are"} still working and will finish on their own.` +
          `\n  Start Cubicle again to see what they did. (To stop them instead, click Stop team before closing.)`,
      );
    } else {
      console.log("\n  Stopping the team…");
    }
    if (!demo) removeServerFile(app.workspace.root, process.pid);
    await app.close({ keepAgents: keep });
    process.exit(0);
  };
  // SIGHUP too (the terminal closed), so .cubicle/server.json isn't left behind.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => void shutdown());
}

/**
 * `cubicle mcp`: the team as tools for your own Claude Code, over stdio.
 * Nothing may print to stdout here: it's the MCP channel.
 */
async function bridge(repoDir: string) {
  const root = await repoRoot(repoDir);
  const office = realOffice(root, fileURLToPath(import.meta.url));
  const transport = new StdioServerTransport();
  transport.onclose = () => {
    office.stop();
    process.exit(0);
  };
  process.stdin.on("end", () => transport.onclose?.());
  await createTeamBridge(office.find).connect(transport);
}

/** The top of the git repo `dir` is in (where Cubicle keeps .cubicle/), or `dir` itself outside git. */
function repoRoot(dir: string): Promise<string> {
  return new Promise<string>((done) =>
    execFile("git", ["rev-parse", "--show-toplevel"], { cwd: dir }, (error, stdout) => done(error ? dir : stdout.trim())),
  );
}

/**
 * `cubicle report`: reads .cubicle/ and prints the report. With --csv it also
 * writes the audit export. With --json, stdout is only the JSON, so it can be
 * piped; anything else goes to stderr.
 */
async function report(command: Extract<CliCommand, { kind: "report" }>) {
  const root = await repoRoot(command.repoDir);
  const history = readHistory(join(root, ".cubicle"));
  const result = buildReport({ state: history.state, events: history.events, since: command.since, now: Date.now() });
  const say = command.json ? (line: string) => console.error(line) : (line: string) => console.log(line);
  if (command.json) console.log(JSON.stringify(result, null, 2));
  else process.stdout.write(formatReport(result));
  if (history.skipped > 0) say(`\nSkipped ${history.skipped} line(s) of .cubicle/events.jsonl that couldn't be read.`);
  if (command.csvDir) {
    const written = writeCsvFiles(command.csvDir, reportCsvFiles(result));
    say(`\nWrote ${written.length} CSV files to ${command.csvDir}: ${written.map((p) => basename(p)).join(", ")}.`);
    say("They hold task text and review findings. Keep them out of public places.");
  }
}

main().catch((error: unknown) => {
  console.error(`\n  ${(error as Error).message}\n`);
  process.exit(1);
});

/** "Ada", "Ada and Linus", "Ada, Linus and Grace". */
function listNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
