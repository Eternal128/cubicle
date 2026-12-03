// Vercel's "Ignored Build Step" for the hosted demo (vercel.json →
// ignoreCommand). Vercel runs it before every build: exit 0 skips the
// build, exit 1 runs it.
//
// Why: the Hobby plan caps builds per day. With many open pull requests,
// every push (and every "merge main into this branch") started a preview
// build, the cap ran out, and main's own deploy failed with "Deployment
// rate limited". So main always builds, and a preview builds only when the
// push can change what the demo shows.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// Files that are never part of the demo bundle. Everything else (all of
// src/, the Vite and TypeScript configs, package files, vercel.json, this
// script) may change the demo, so it builds. The blog's posts are docs, but
// the demo's Blog tab shows them, so a new post builds too.
const NOT_IN_DEMO = [
  /^docs\/(?!decisions\/blog\/)/,
  /^agent-skills\//,
  /^test\//,
  /^\.github\//,
  /^\.githooks\//,
  /^[^/]+\.md$/,
  /^LICENSE$/,
  /^playwright\.config\.ts$/,
  /^vitest\.config\.ts$/,
  /^scripts\/prepare\.mjs$/,
];

// A commit that only brings main into a pull request's branch: main's own
// deploy already covers those changes, and the preview of the branch's own
// work is still up to date.
const MAIN_MERGE = /^Merge (remote-tracking )?branch '(origin\/)?main'/;

/**
 * Decides whether Vercel should build this push.
 * @param {{ ref: string | undefined, message: string, changedFiles: string[] | null }} push
 *   changedFiles is null when git couldn't tell what changed.
 * @returns {{ build: boolean, reason: string }}
 */
export function decideBuild({ ref, message, changedFiles }) {
  if (!ref || ref === "main") return { build: true, reason: "main always deploys" };
  if (MAIN_MERGE.test(message)) return { build: false, reason: "only brings in main, which deploys on its own" };
  if (changedFiles === null) return { build: true, reason: "couldn't tell what changed, so building to be safe" };
  const demoFiles = changedFiles.filter((file) => !NOT_IN_DEMO.some((pattern) => pattern.test(file)));
  if (demoFiles.length === 0) return { build: false, reason: "no change to the demo (docs, tests or CI only)" };
  return { build: true, reason: `the demo may change (${demoFiles.slice(0, 3).join(", ")}${demoFiles.length > 3 ? ", …" : ""})` };
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

function changedSince(base) {
  try {
    const out = git(["diff", "--name-only", base, "HEAD"]);
    return out === "" ? [] : out.split("\n");
  } catch {
    return null;
  }
}

function main() {
  const message = (() => {
    try {
      return git(["log", "-1", "--format=%s"]);
    } catch {
      return "";
    }
  })();
  // Prefer the last commit Vercel deployed for this branch; Vercel's clone
  // is shallow, so it may be missing, and then compare with the parent.
  const previous = process.env.VERCEL_GIT_PREVIOUS_SHA;
  const changedFiles = (previous ? changedSince(previous) : null) ?? changedSince("HEAD^");
  const { build, reason } = decideBuild({ ref: process.env.VERCEL_GIT_COMMIT_REF, message, changedFiles });
  console.log(`${build ? "Building" : "Skipping build"}: ${reason}.`);
  process.exit(build ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
