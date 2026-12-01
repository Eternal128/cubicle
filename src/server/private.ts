// Keeps .cubicle/ private to the user who runs Cubicle. It holds the team's
// state and logs, each turn's output, and secrets: the environment variables
// and MCP header tokens set in Settings (config.json) and the agents' tool
// secrets (secrets.json). On a shared machine, nobody else should read them.
import { chmodSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Files in .cubicle/ that hold secrets. */
export const SECRET_FILES = ["config.json", "secrets.json"];

/**
 * Makes the folder readable only by its owner (0700), and its secret files
 * too (0600), creating the folder if needed. Returns what it had to tighten.
 * On Windows, file modes don't apply; the user's profile folders already
 * keep other users out.
 */
export function makePrivate(dir: string): string[] {
  if (process.platform === "win32") return [];
  const tightened: string[] = [];
  const tighten = (path: string, mode: number) => {
    try {
      chmodSync(path, mode);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "an error";
      throw new Error(
        `Cubicle can't make ${path} private (${code}). It may belong to another user, for example after running Cubicle with sudo. ` +
          `Fix it with: sudo chown -R "$(whoami)" "${dir}"`,
      );
    }
    tightened.push(path);
  };
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  if ((statSync(dir).mode & 0o077) !== 0) tighten(dir, 0o700);
  for (const name of SECRET_FILES) {
    const file = join(dir, name);
    if (existsSync(file) && (statSync(file).mode & 0o077) !== 0) tighten(file, 0o600);
  }
  return tightened;
}
