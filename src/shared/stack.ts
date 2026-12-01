// Turning a detected stack into Claude Code permission rules. Shared: the
// Settings window offers these, and the server applies them.
import type { ProjectStack } from "./types.js";

/** Claude Code permission rules that let workers run the project's own commands. */
export function allowRulesFor(stack: ProjectStack | null | undefined): string[] {
  if (!stack) return [];
  return (["test", "typecheck", "lint", "build"] as const).flatMap((k) => (stack[k] ? [`Bash(${stack[k]}:*)`] : []));
}

