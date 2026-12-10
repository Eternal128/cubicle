// Builds the Claude Code plugin that gives one agent its skills. Each role
// gets its own small pack (a folder with a plugin manifest and copies of just
// its skills), passed with --plugin-dir, so a reviewer never sees a builder's
// skills and the other way round. Packs are named by a hash of their content:
// the same skills give the same folder, built once, and an upgrade that
// changes a skill gets a fresh one.
//
// Packs live in the system temp folder, which cleans itself: macOS deletes
// files there that nobody has touched for about three days and leaves the
// folders. So every use checks the pack is whole, puts back any file that is
// gone, and touches the rest, so a pack in use is never old enough to purge.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type AgentSkill, SKILL_PACK_NAME } from "../../shared/agent-skills.js";

/** Cubicle's editions of the skills: agent-skills/ at the package root (three levels up from src/ or dist/ server/runtime). */
export const SKILLS_SOURCE = fileURLToPath(new URL("../../../agent-skills", import.meta.url));

/** Where packs are built when the caller doesn't say. */
export const DEFAULT_PACKS_DIR = join(tmpdir(), "cubicle-skill-packs");

const MANIFEST = ".claude-plugin/plugin.json";

/**
 * Permission rules that let an agent read the files its skills ship (an icon
 * pack, a reference page) and never change them. The pack sits outside the
 * agent's desk, where Claude Code refuses reads unless a rule allows them.
 */
export function packRules(pack: string | null): { allow: string[]; deny: string[] } {
  if (!pack) return { allow: [], deny: [] };
  const real = existsSync(pack) ? realpathSync(pack) : pack;
  // Both spellings: macOS's temp folder is a symlink (/var is /private/var), and the agent may read through either.
  const paths = [...new Set([pack, real])];
  return { allow: paths.map((p) => `Read(/${p}/**)`), deny: paths.map((p) => `Edit(/${p}/**)`) };
}

/** Every file under a folder, as sorted relative paths. */
function filesIn(dir: string, prefix = ""): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? filesIn(path, `${prefix}${name}/`) : [`${prefix}${name}`];
    });
}

/** A name no other turn, in this process or another, will pick. */
function scratchName(path: string): string {
  return `${path}.${process.pid}.${globalThis.crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Puts back every file of the pack that is missing and touches the ones
 * that are there. Each file is written beside its name and renamed into
 * place, so a reader (or a second turn healing the same pack) only ever sees
 * a whole file or none. Two turns writing the same file write the same
 * bytes, since the folder's name is the hash of its content.
 */
function heal(dir: string, files: Map<string, Buffer>): void {
  const now = new Date();
  for (const [file, data] of files) {
    const path = join(dir, file);
    if (existsSync(path)) {
      try {
        utimesSync(path, now, now);
      } catch {
        // Touching only delays the purge; a pack we can read but not touch still works.
      }
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    const scratch = scratchName(path);
    writeFileSync(scratch, data);
    renameSync(scratch, path);
  }
}

/**
 * The plugin folder holding these skills, built if it isn't there yet and
 * repaired if the system purged some of its files.
 * Returns null when there are no skills, or the skills aren't installed
 * (an agent then works from its brief alone, as before skills existed).
 */
export function skillPack(skills: AgentSkill[], source = SKILLS_SOURCE, packsDir = DEFAULT_PACKS_DIR): string | null {
  if (skills.length === 0) return null;
  const folders = [...new Set(skills)].sort();
  if (!folders.every((s) => existsSync(join(source, s, "SKILL.md")))) return null;

  const files = new Map<string, Buffer>([
    [
      MANIFEST,
      Buffer.from(
        JSON.stringify({
          name: SKILL_PACK_NAME,
          version: "1.0.0",
          description: "Cubicle's editions of open-source agent skills (MIT and Apache-2.0), for one agent's role.",
        }),
      ),
    ],
  ]);
  const hash = createHash("sha256");
  for (const skill of folders) {
    for (const file of filesIn(join(source, skill))) {
      const data = readFileSync(join(source, skill, file));
      hash.update(`${skill}/${file}\0`);
      hash.update(data);
      files.set(`skills/${skill}/${file}`, data);
    }
  }
  const dir = join(packsDir, hash.digest("hex").slice(0, 16));

  if (!existsSync(dir)) {
    // Built beside its final name and renamed into place, so two turns starting at once never see half a pack.
    mkdirSync(packsDir, { recursive: true, mode: 0o700 });
    const building = scratchName(dir);
    heal(building, files);
    try {
      renameSync(building, dir);
    } catch {
      // Another turn put its copy in place first. Theirs gets checked below like any other.
      rmSync(building, { recursive: true, force: true });
    }
  }
  heal(dir, files);
  return dir;
}
