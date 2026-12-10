// Builds the Claude Code plugin that gives one agent its skills. Each role
// gets its own small pack (a folder with a plugin manifest and copies of just
// its skills), passed with --plugin-dir, so a reviewer never sees a builder's
// skills and the other way round. Packs are named by a hash of their content:
// the same skills give the same folder, built once, and an upgrade that
// changes a skill gets a fresh one.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type AgentSkill, SKILL_PACK_NAME } from "../../shared/agent-skills.js";

/** Cubicle's editions of the skills: agent-skills/ at the package root (three levels up from src/ or dist/ server/runtime). */
export const SKILLS_SOURCE = fileURLToPath(new URL("../../../agent-skills", import.meta.url));

/** Where packs are built when the caller doesn't say. */
export const DEFAULT_PACKS_DIR = join(tmpdir(), "cubicle-skill-packs");

/**
 * Permission rules that let an agent read the files its skills ship (an icon
 * pack, a reference page) and never change them. The pack sits outside the
 * agent's desk, where Claude Code refuses reads unless a rule allows them.
 * The real path, because macOS puts the temp folder behind a /var symlink.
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

/**
 * The plugin folder holding these skills, built if it isn't there yet.
 * Returns null when there are no skills, or the skills aren't installed
 * (an agent then works from its brief alone, as before skills existed).
 */
export function skillPack(skills: AgentSkill[], source = SKILLS_SOURCE, packsDir = DEFAULT_PACKS_DIR): string | null {
  if (skills.length === 0) return null;
  const folders = [...new Set(skills)].sort();
  if (!folders.every((s) => existsSync(join(source, s, "SKILL.md")))) return null;

  const hash = createHash("sha256");
  for (const skill of folders) {
    for (const file of filesIn(join(source, skill))) {
      hash.update(`${skill}/${file}\0`);
      hash.update(readFileSync(join(source, skill, file)));
    }
  }
  const dir = join(packsDir, hash.digest("hex").slice(0, 16));
  if (existsSync(join(dir, ".claude-plugin", "plugin.json"))) return dir;

  // Built beside its final name and renamed into place, so two turns starting at once never see half a pack.
  mkdirSync(packsDir, { recursive: true, mode: 0o700 });
  const building = `${dir}.${process.pid}.${globalThis.crypto.randomUUID().slice(0, 6)}`;
  mkdirSync(join(building, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(building, ".claude-plugin", "plugin.json"),
    JSON.stringify({
      name: SKILL_PACK_NAME,
      version: "1.0.0",
      description: "Cubicle's editions of open-source agent skills (MIT and Apache-2.0), for one agent's role.",
    }),
  );
  for (const skill of folders) cpSync(join(source, skill), join(building, "skills", skill), { recursive: true });
  try {
    renameSync(building, dir);
  } catch {
    // Another turn built the same pack first: use theirs.
    rmSync(building, { recursive: true, force: true });
  }
  return dir;
}
