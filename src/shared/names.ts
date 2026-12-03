// Agent names and branch names. Pure, shared by server and UI.

/** The lead's name. Workers get names from WORKER_NAMES, in order. */
export const LEAD_NAME = "Dr. Deadline";

/** Named after computing pioneers. Eight is the most the office has room for. */
export const WORKER_NAMES = ["Ada", "Linus", "Grace", "Alan", "Barbara", "Dennis", "Fran", "Guido"] as const;

export const MAX_WORKERS = WORKER_NAMES.length;

export const BRANCH_PREFIX = "feat/";

/** `feat/<slug>` in lowercase kebab-case, the only branch shape Cubicle pushes. */
export const BRANCH_PATTERN = /^feat\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

const MAX_SLUG = 48;

/**
 * Turns a task title into a branch slug: "Add a Dark-mode toggle!" → "add-a-dark-mode-toggle".
 * Falls back to "task" when nothing usable is left.
 */
export function slugify(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG)
    .replace(/-+$/g, "");
  return slug || "task";
}

/**
 * The branch for a task. `taken` holds branch names already in use, so two
 * tasks with the same title get feat/x and feat/x-2.
 */
export function branchForTask(title: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  const base = `${BRANCH_PREFIX}${slugify(title)}`;
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

export function isValidBranch(branch: string): boolean {
  return BRANCH_PATTERN.test(branch);
}

/** Where a ticket's parts are built. Private: Cubicle never pushes a branch under it. */
export const PART_PREFIX = "cubicle/";

/**
 * The private branch for a part of a ticket: cubicle/<ticket id>/<slug>.
 * `taken` holds branch names already in use.
 */
export function partBranch(ticketId: string, title: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  const base = `${PART_PREFIX}${ticketId}/${slugify(title)}`;
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

export function isPartBranch(branch: string): boolean {
  return branch.startsWith(PART_PREFIX);
}

/** Branch names a ticket can never use, whatever the base branch is. */
const PROTECTED = new Set(["main", "master", "head", "trunk"]);

/**
 * Why a branch name the human gave for a ticket can't be used, or null if it
 * can. Follows git's own rules for names (git check-ref-format), and keeps
 * Cubicle's promise: never the base branch, never main.
 */
export function ticketBranchProblem(branch: string, baseBranch: string): string | null {
  const name = branch.trim();
  if (!name) return "Give the ticket's branch a name, like feature/PROJ-123-add-retry.";
  if (name.length > 120) return "That branch name is longer than 120 characters.";
  if (!/^[\w./+-]+$/.test(name)) return `"${name}" has characters git doesn't allow in a branch name. Use letters, numbers, and . _ - / +.`;
  if (name.startsWith("/") || name.endsWith("/") || name.includes("//")) return `"${name}" can't start or end with "/", or have "//" in it.`;
  if (name.endsWith(".") || name.includes("..") || name.split("/").some((part) => part.startsWith(".") || part.endsWith(".lock"))) {
    return `"${name}" isn't a name git accepts: no "..", no part starting with "." and none ending in ".lock".`;
  }
  if (name.startsWith("-")) return `"${name}" can't start with "-".`;
  if (name === baseBranch || PROTECTED.has(name.toLowerCase())) return `"${name}" is a branch Cubicle never works on. Give the ticket a branch of its own.`;
  if (isPartBranch(name)) return `Branches under "${PART_PREFIX}" are where Cubicle builds the parts. Pick another name.`;
  return null;
}

/** Initials for an avatar: "Ada" → "A", "Barbara" → "B". */
export function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}
