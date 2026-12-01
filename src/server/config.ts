// Reads .cubicle/config.json. Every field is optional; zod fills in defaults
// and turns a typo into a readable error instead of a silent misconfiguration.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { configSchema, type CubicleConfig } from "../shared/schemas.js";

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

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
