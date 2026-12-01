#!/usr/bin/env node
// `cubicle`: start the office for the repo you're in, and open it in the browser.
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, "..", "..", "package.json"), "utf8")) as { version: string };

const HELP = `cubicle ${pkg.version}
Run a small team of AI coding agents on your repo, and watch them work.

Usage
  cubicle [options]

Options
  --repo <path>     The repo to work on (default: the current folder)
  --workers <n>     How many workers, 1-8 (default: 2, or .cubicle/config.json)
  --port <n>        Port for the office (default: 4747)
  --demo            A simulated team on a made-up repo. No API key, no cost.
  --no-open         Don't open the browser
  -v, --version     Print the version
  -h, --help        Show this help

Config
  .cubicle/config.json in your repo: workers, model, turnBudgetUsd,
  agentBudgetUsd, workerAllowedTools, baseBranch.`;

function openBrowser(url: string) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => undefined).unref();
}

async function claudeVersion(): Promise<string | null> {
  try {
    const { stdout } = await promisify(execFile)("claude", ["--version"]);
    return stdout.trim();
  } catch {
    return null;
  }
}

function envNumber(name: string): number | undefined {
  const value = Number(process.env[name]);
  return process.env[name] && Number.isFinite(value) && value >= 0 ? value : undefined;
}

async function main() {
  const { values } = parseArgs({
    options: {
      repo: { type: "string" },
      workers: { type: "string" },
      port: { type: "string", default: "4747" },
      demo: { type: "boolean", default: false },
      "no-open": { type: "boolean", default: false },
      version: { type: "boolean", short: "v" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(HELP);
  if (values.version) return console.log(pkg.version);

  const demo = values.demo;
  const repoDir = resolve(values.repo ?? process.cwd());
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port must be a number from 0 to 65535.`);

  if (!demo) {
    const version = await claudeVersion();
    if (!version) {
      throw new Error("Claude Code isn't installed (no `claude` on PATH). Install it from https://claude.com/claude-code, or try `cubicle --demo`.");
    }
  }

  const config = loadConfig(demo ? null : repoDir, { workers: values.workers ? Number(values.workers) : undefined });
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
  });

  const team = app.store.agents().map((a) => a.name).join(", ");
  console.log(`\n  Cubicle ${pkg.version}${demo ? "  (demo: simulated team, no cost)" : ""}`);
  console.log(`  Repo:   ${app.workspace.repoName}${demo ? "" : `  (${app.workspace.root})`}`);
  console.log(`  Team:   ${team}`);
  console.log(`  Office: ${app.url}\n`);
  console.log("  Press Ctrl+C to stop.\n");
  if (!values["no-open"]) openBrowser(app.url);

  let closing = false;
  const shutdown = async () => {
    if (closing) process.exit(1);
    closing = true;
    console.log("\n  Stopping the team…");
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((error: unknown) => {
  console.error(`\n  ${(error as Error).message}\n`);
  process.exit(1);
});
