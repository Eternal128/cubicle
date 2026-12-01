// Agent names and branch names. Pure, shared by server and UI.

/** The lead's name. Workers get names from WORKER_NAMES, in order. */
export const LEAD_NAME = "Dr. Deadline";

/** Named after computing pioneers. Eight is the most the office has room for. */
export const WORKER_NAMES = ["Ada", "Linus", "Grace", "Alan", "Barbara", "Dennis", "Fran", "Guido"] as const;

/** The QA tester's default name (Margaret Hamilton), when one is hired. */
export const QA_NAME = "Margaret";

/** The reviewer's default name (Edsger Dijkstra), when one is hired. */
export const REVIEWER_NAME = "Edsger";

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

/** Initials for an avatar: "Ada" → "A", "Barbara" → "B". */
export function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}
