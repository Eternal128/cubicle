// Runs on `npm install` in a clone of this repo: turns on the repo's git
// hooks, then builds the server and the UI so `npm install -g .` (or
// `npm link`) gives you a working `cubicle` command. Release tarballs
// already contain dist/, so installing one never runs this.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

// An installed package (from a release tarball or the registry) has no
// source to build: dist/ is already there. Do nothing, so an install can
// never fail here, even if npm runs this script.
if (!existsSync("src") || !existsSync("tsconfig.json")) process.exit(0);

if (existsSync(".git") && existsSync(".githooks")) {
  try {
    execFileSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "ignore" });
  } catch {
    // Not fatal: hooks are a convenience for contributors.
  }
}

execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "build"], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
