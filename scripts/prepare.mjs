// Runs on `npm install` in this repo, and when someone installs Cubicle
// straight from GitHub (`npm install -g github:Eternal128/cubicle`), which
// has no prebuilt dist/. Turns on the repo's git hooks if this is a clone,
// then builds the server and the UI.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

if (existsSync(".git") && existsSync(".githooks")) {
  try {
    execFileSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "ignore" });
  } catch {
    // Not fatal: hooks are a convenience for contributors.
  }
}

execFileSync(npm, ["run", "build"], { stdio: "inherit", shell: process.platform === "win32" });
