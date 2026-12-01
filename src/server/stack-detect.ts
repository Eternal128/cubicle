// Reads the repo's manifest files for stack detection (core/stack.ts does the
// thinking). Only small, known files at the repo root are read.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { detectStack, type ProjectStack, STACK_FILES } from "./core/stack.js";

const MAX_BYTES = 256 * 1024;

export function detectRepoStack(root: string): ProjectStack {
  const files: Partial<Record<(typeof STACK_FILES)[number], string>> = {};
  for (const name of STACK_FILES) {
    const path = join(root, name);
    try {
      if (existsSync(path) && statSync(path).isFile()) files[name] = statSync(path).size <= MAX_BYTES ? readFileSync(path, "utf8") : "";
    } catch {
      // Unreadable: skip it.
    }
  }
  return detectStack(files);
}
