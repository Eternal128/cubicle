// Installs a packed Cubicle (npm pack's .tgz) the way a user would, into an
// empty folder, and checks it runs: the version, then the demo office with its
// page and every asset the page loads. CI and the release workflow run it, so
// a file missing from the package is found before anyone installs it.
//
//   node scripts/smoke-package.mjs cubicle-ai-1.2.3.tgz
//
// npm fetches the runtime dependencies, so it needs the network; that's why it
// isn't a test in test/.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const START_LIMIT_MS = 60_000;

const tarball = resolve(process.argv[2] ?? "");
if (!process.argv[2] || !existsSync(tarball)) {
  console.error("Say which package to check: node scripts/smoke-package.mjs <file.tgz>");
  process.exit(1);
}

function check(ok, what) {
  if (!ok) throw new Error(`this check failed: ${what}`);
  console.log(`  ok  ${what}`);
}

/** Starts the demo on a free port and resolves with the address it prints. */
function startDemo(cli, cwd) {
  const child = spawn(process.execPath, [cli, "--demo", "--no-open", "--port", "0"], { cwd, stdio: ["ignore", "pipe", "pipe"] });
  const url = new Promise((done, fail) => {
    let out = "";
    const limit = setTimeout(() => fail(new Error(`The demo didn't start in ${START_LIMIT_MS / 1000} s:\n${out}`)), START_LIMIT_MS);
    const read = (chunk) => {
      out += chunk;
      const found = /Office: (http:\/\/\S+)/.exec(out);
      if (!found) return;
      clearTimeout(limit);
      done(found[1]);
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("exit", (code) => {
      clearTimeout(limit);
      fail(new Error(`The demo stopped with exit code ${code}:\n${out}`));
    });
  });
  return { child, url };
}

const folder = mkdtempSync(join(tmpdir(), "cubicle-smoke-"));
let demo = null;
try {
  writeFileSync(join(folder, "package.json"), '{ "private": true }\n');
  execFileSync("npm", ["install", "--no-audit", "--no-fund", tarball], { cwd: folder, stdio: "inherit" });

  const installed = join(folder, "node_modules", "cubicle-ai");
  const { version } = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
  const cli = join(installed, "dist", "server", "cli.js");
  const printed = execFileSync(join(folder, "node_modules", ".bin", "cubicle"), ["--version"], { cwd: folder, encoding: "utf8" }).trim();
  check(printed === version, `cubicle --version prints ${version}`);
  check(!existsSync(join(folder, "node_modules", "@anthropic-ai", "claude-agent-sdk")), "the 400 MB Agent SDK isn't installed along with it");

  demo = startDemo(cli, folder);
  const url = await demo.url;
  const page = await fetch(url);
  const html = await page.text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  check(page.ok && assets.length > 0, "the office page loads");
  for (const asset of assets) check((await fetch(url + asset)).ok, `${asset} loads`);
  const state = await (await fetch(`${url}/api/state`)).json();
  check(state.demo === true && state.agents.length > 0, "the demo team is in the office");
} catch (error) {
  console.error(`\nThe package is broken, ${error.message}`);
  process.exitCode = 1;
} finally {
  demo?.child.kill();
  rmSync(folder, { recursive: true, force: true });
}
