// Reads .cubicle/config.json. Every field is optional; zod fills in defaults
// and turns a typo into a readable error instead of a silent misconfiguration.
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configSchema, type CubicleConfig } from "../shared/schemas.js";
import { makePrivate } from "./private.js";

export function configPath(root: string): string {
  return join(root, ".cubicle", "config.json");
}

export function loadConfig(root: string | null, overrides: Partial<CubicleConfig> = {}): CubicleConfig {
  let raw: unknown = {};
  const file = root ? configPath(root) : null;
  if (file && existsSync(file)) {
    try {
      raw = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw new Error(`${file} isn't valid JSON.`);
    }
  }
  const result = configSchema.safeParse({ ...(raw as object), ...stripUndefined(overrides) });
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n");
    throw new Error(`Problems in ${file ?? "the config"}:\n${problems}`);
  }
  return result.data;
}

/** Saves settings changed in the UI. Written atomically, so a crash never leaves half a file. */
export function saveConfig(root: string, config: CubicleConfig) {
  const file = configPath(root);
  makePrivate(join(root, ".cubicle"));
  // It can hold secrets (agents' environment variables, MCP header tokens): readable only by you.
  writeFileSync(`${file}.tmp`, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== "win32") chmodSync(`${file}.tmp`, 0o600); // in case a stale .tmp was already there
  renameSync(`${file}.tmp`, file);
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
