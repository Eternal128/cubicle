// Checks that a repo's .cubicle/ is yours and didn't come with the repo.
// Cubicle trusts what's in there: settings that start programs, give agents
// variables from your shell or turn the sandbox off, the agents' secrets, and
// the team's state. Cubicle keeps the folder out of git, so anything in it
// that git tracks was written by someone else, or put there on purpose.
// Call this before reading anything in the folder.
import { execFile } from "node:child_process";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

// In English, because one answer is told apart by its words.
const git = async (cwd: string, ...args: string[]) =>
  (await promisify(execFile)("git", args, { cwd, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, LC_ALL: "C" } })).stdout;

/** Files named in the message before "and N more". */
const NAMED = 5;

/** The top of the git repo `dir` is in (where Cubicle keeps .cubicle/), or `dir` itself outside git. */
export async function repoRoot(dir: string): Promise<string> {
  try {
    return (await git(dir, "rev-parse", "--show-toplevel")).replace(/\r?\n$/, "");
  } catch {
    return dir;
  }
}

/** Throws a sentence saying what to do if the .cubicle/ in `root` came with the repo, or isn't a real folder. */
export async function refuseForeignFolder(root: string): Promise<void> {
  const folder = join(root, ".cubicle");
  const stat = lstatSync(folder, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) {
    throw new Error(
      `${folder} is ${stat.isSymbolicLink() ? "a link to somewhere else" : "a file"}, not a folder, so Cubicle didn't read it. Cubicle keeps its settings and secrets there, in a folder of its own. Remove it and start Cubicle again.`,
    );
  }

  // Outside a repo nothing is tracked. Inside one, a git that can't answer stops us rather than letting the folder through.
  try {
    await git(root, "rev-parse", "--git-dir");
  } catch (error) {
    const { code, stderr } = error as { code?: unknown; stderr?: string };
    if (code === "ENOENT" || /not a git repository/i.test(stderr ?? "")) return; // without git no team can start; doctor says so
    throw new Error(`Cubicle couldn't ask git whether ${folder} came with the repo: ${firstLine(error)}`);
  }
  let listed: string;
  try {
    // Any case: on macOS and Windows a committed .Cubicle/ is the same folder.
    listed = await git(root, "--icase-pathspecs", "ls-files", "-z", "--", ".cubicle");
  } catch (error) {
    throw new Error(`Cubicle couldn't ask git whether ${folder} came with the repo: ${firstLine(error)}`);
  }
  const tracked = [...new Set(listed.split("\0").filter(Boolean))];
  if (tracked.length === 0) return;

  // File names are the repo's text: quoted, so they can't write to your terminal.
  const names = tracked.slice(0, NAMED).map((name) => JSON.stringify(name));
  const more = tracked.length > NAMED ? ` and ${tracked.length - NAMED} more` : "";
  const top = [...new Set(tracked.map((name) => name.split("/")[0]!))].map((name) => JSON.stringify(name)).join(" ");
  throw new Error(
    `This repo has Cubicle's own files committed to git: ${names.join(", ")}${more}. Cubicle didn't read them, because they can start programs on this machine and change what agents may do.\n` +
      `  If you didn't write them, delete them: git rm -r -f ${top}\n` +
      `  If they're yours, keep them but take them out of git: git rm -r --cached ${top}\n` +
      `  Run that in ${root}, commit it, then start Cubicle again.`,
  );
}

function firstLine(error: unknown): string {
  const e = error as { stderr?: string; message: string };
  return (e.stderr?.trim() || e.message).split("\n")[0]!;
}
