// Specs and handoffs: the rules Cubicle checks itself, so a task only moves
// forward on facts, never on an agent saying "looks good". Pure, so every rule
// is unit-tested and the browser demo runs the same checks.
import type { BuildReport, CheckGate, CheckStep, ReviewFinding, ReviewSeverity, RiskReason, TaskSpec } from "../../shared/types.js";
import type { FileChange } from "../workspace/types.js";
import { GATE_ORDER } from "../../shared/checkers.js";

export const RISK_REASONS: RiskReason[] = ["auth", "payments", "data", "infra", "security", "public_api"];

export const RISK_LABEL: Record<RiskReason, string> = {
  auth: "sign-in and access",
  payments: "payments",
  data: "data and schema",
  infra: "infrastructure",
  security: "security",
  public_api: "public API",
};

// What makes a change high risk, by its words and by the files it touches.
// Deliberately specific: "checkout" or "design tokens" alone aren't risky.
const WORDS: [RiskReason, RegExp][] = [
  // "Sessions" alone is a workshop's opening times as often as a login: only a sign-in session counts.
  [
    "auth",
    /\b(auth\w*|log ?ins?|sign ?ins?|sign ?ups?|passwords?|(user|login|browser) sessions?|session (cookies?|tokens?|ids?|keys?|stores?|storage|expir\w*|timeouts?|hijack\w*|fixation|management)|(revoke|invalidate|expire|end)\w* (all |their |the user's |every )?sessions?|oauth|jwt|permissions?|access control|2fa|mfa)\b/i,
  ],
  ["payments", /\b(payments?|stripe|billing|invoices?|refunds?|subscriptions?|paypal|card details)\b/i],
  ["data", /\b(migrations?|database schema|schema change|drop table|alter table|sql|backfill|delete (all )?user data)\b/i],
  ["infra", /\b(deploy\w*|dockerfile|docker|kubernetes|k8s|terraform|github actions|ci pipeline|nginx|load balancer)\b/i],
  ["security", /\b(secrets?|encrypt\w*|decrypt\w*|xss|csrf|sanitiz\w*|sql injection|api keys?|cors)\b/i],
  ["public_api", /\b(public api|breaking change|api version\w*|webhooks?)\b/i],
];
const PATHS: [RiskReason, RegExp][] = [
  ["auth", /(^|\/)(auth|login|sessions?|permissions?)([/._-]|$)/i],
  ["payments", /(^|\/)(payments?|billing|stripe|checkout\/payment)([/._-]|$)/i],
  ["data", /(^|\/)(migrations?|db)\/|schema\.(prisma|sql)$|\.sql$/i],
  ["infra", /(^|\/)(\.github\/workflows\/|dockerfile|docker-compose|terraform\/|k8s\/|infra\/)/i],
  ["security", /(^|\/)(security|crypto)([/._-]|$)|\.env(\.|$)/i],
];

export interface RiskSignal {
  reason: RiskReason;
  /** The word or file that set it off, for the explanation. */
  because: string;
}

const OUT_OF_SCOPE = /^(\s*)([-*•]\s+)?[*_#>\s]*out of scope\b[*_]*:?[*_]*\s*(.*)$/i;
const LABEL = /^\s*(?:[-*•]\s+)?[*_#>\s]*[A-Za-z][\w' ]{0,30}:/;

/**
 * A task's text without its "Out of scope" part: "Out of scope: online
 * payments" says the work stays away from payments, so it mustn't make the
 * task look like payments work. The part is the label's line and the lines
 * nested under it. A bare "Out of scope:" heading also owns the list right
 * below it (blank lines straight after it too), up to a new label. A sibling
 * bullet is in scope again: "- Out of scope: x" then "- Hash passwords" is
 * a password task.
 */
export function inScopeText(text: string): string {
  const kept: string[] = [];
  let part: { indent: number; heading: boolean; started: boolean } | null = null;
  for (const line of text.split("\n")) {
    const label = OUT_OF_SCOPE.exec(line);
    if (label) {
      part = { indent: label[1]!.length, heading: !label[2] && !label[3]!.trim(), started: false };
      continue;
    }
    if (part) {
      const indent = /^\s*/.exec(line)![0].length;
      const blank = line.trim() === "";
      const inside = blank
        ? part.heading && !part.started
        : indent > part.indent || (part.heading && /^\s*[-*•]\s/.test(line) && !LABEL.test(line));
      if (inside) {
        if (!blank) part.started = true;
        continue;
      }
      part = null;
    }
    kept.push(line);
  }
  return kept.join("\n");
}

/** Why a change looks high risk, from its text and the files it lists or touches. */
export function riskSignals(texts: string[], files: string[]): RiskSignal[] {
  const found = new Map<RiskReason, string>();
  for (const text of texts.map(inScopeText)) {
    for (const [reason, re] of WORDS) {
      const m = re.exec(text);
      if (m && !found.has(reason)) found.set(reason, `"${m[0]}"`);
    }
  }
  for (const file of files) {
    for (const [reason, re] of PATHS) if (re.test(file) && !found.has(reason)) found.set(reason, file);
  }
  return [...found].map(([reason, because]) => ({ reason, because }));
}

/**
 * The risk floor: a spec (or a PR) that looks high risk is high risk,
 * whatever the lead said. Returns the spec as it should be, with the reason
 * when it was raised.
 */
export function applyRiskFloor(spec: TaskSpec, signals: RiskSignal[]): { spec: TaskSpec; raised: string | null } {
  const missing = signals.filter((s) => !spec.riskReasons.includes(s.reason));
  if (spec.risk === "high" && missing.length === 0) return { spec, raised: null };
  if (spec.risk === "low" && signals.length === 0) return { spec, raised: null };
  if (spec.risk === "high") return { spec: { ...spec, riskReasons: [...spec.riskReasons, ...missing.map((s) => s.reason)] }, raised: null };
  const raised = `Raised to high risk: ${signals.map((s) => `${s.because} (${RISK_LABEL[s.reason]})`).join(", ")}.`;
  return {
    spec: { ...spec, risk: "high", riskReasons: [...new Set([...spec.riskReasons, ...signals.map((s) => s.reason)])], raisedBecause: raised },
    raised,
  };
}

/** Text compared loosely: case, spacing and Markdown emphasis don't matter. */
function loose(text: string): string {
  return text
    .toLowerCase()
    .replace(/[*_`>#|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A rule the lead quotes must really be in the repo's instructions. Returns the ones that aren't. */
export function missingRules(rules: string[], docs: string[]): string[] {
  const haystack = docs.map(loose);
  return rules.filter((rule) => {
    const needle = loose(rule);
    return needle.length > 0 && !haystack.some((doc) => doc.includes(needle));
  });
}

/** A repo-relative path that can't escape the repo. */
export function safeRepoPath(path: string): boolean {
  return path.length > 0 && !path.startsWith("/") && !path.split(/[\\/]/).includes("..");
}

/** Every acceptance criterion answered exactly once, with evidence. Returns what's wrong, or null. */
export function checkBuildReport(spec: TaskSpec, report: Partial<BuildReport>): string | null {
  const tested = report.tested;
  if (!tested || (tested.commands.length === 0 && !tested.skipReason?.trim())) {
    return "Say how you tested it: the commands you ran (tested.commands), or why no test applies (tested.skipReason).";
  }
  const criteria = report.criteria ?? [];
  const n = spec.acceptance.length;
  const counts = new Map<number, number>();
  for (const c of criteria) counts.set(c.criterion, (counts.get(c.criterion) ?? 0) + 1);
  const outOfRange = criteria.filter((c) => c.criterion < 1 || c.criterion > n).map((c) => c.criterion);
  if (outOfRange.length > 0) return `There ${n === 1 ? "is 1 acceptance criterion" : `are ${n} acceptance criteria`}; criterion ${outOfRange[0]} doesn't exist.`;
  const doubled = [...counts].find(([, k]) => k > 1)?.[0];
  if (doubled !== undefined) return `Acceptance criterion ${doubled} is answered twice. Answer each one once.`;
  const missing = spec.acceptance.map((_, i) => i + 1).filter((i) => !counts.has(i));
  if (missing.length > 0) {
    return `Acceptance criterion ${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} no answer. For each one, say met or not met, with evidence: ${missing.map((i) => `${i}. "${spec.acceptance[i - 1]}"`).join(" ")}`;
  }
  const thin = criteria.find((c) => c.evidence.trim().length < 3);
  if (thin) return `Acceptance criterion ${thin.criterion} needs evidence: a test, a file, or what you checked.`;
  return null;
}

/** What a task touches, beyond its risk, that decides which auditors read it. */
export interface CheckNeeds {
  /** It changes something people see or use: accessibility reads it. */
  ui: boolean;
  /** It could make something slower: performance reads it. */
  performance: boolean;
}

// Deliberately specific, like the risk words: "page" alone isn't UI work, and "fast" alone isn't performance work.
// An endpoint that returns a list (a search API, an export) is performance work even when nobody says "slow":
// the gate benchmark's unbounded search never reached the performance auditor.
// A new website is both: people use it (accessibility), and its fonts, pictures and page weight decide how fast it opens.
const UI_WORDS =
  /\b(ui|user interface|buttons?|forms? (fields?|validation|errors?|labels?)|(sign ?up|sign ?in|log ?in|checkout|contact|search|settings) forms?|modals?|dialogs?|menus?|toggles?|page layouts?|navigation|nav bar|screens?|dark mode|light mode|themes?|colou?r contrast|colou?rs?|keyboard|focus|screen readers?|accessib\w*|a11y|aria|websites?|web ?sites?|(home|landing|new) ?pages?)\b/i;
// Web UI, server-rendered templates, and markup in other UI stacks.
const UI_FILES = /\.(tsx|jsx|vue|svelte|astro|html?|css|scss|sass|less|mdx|erb|hbs|handlebars|ejs|jinja2?|j2|twig|liquid|cshtml|razor|xaml)$|\.blade\.php$/i;
const PERF_WORDS =
  /\b(performance|perf|slow\w*|faster|speed( up)?|latency|load(ing)? time|bundle( size)?|re-?renders?|render(ing)? time|n\+1|(database|db|sql|slow) quer(y|ies)|pagination|paginate|cach(e|es|ing)|large lists?|virtuali[sz]\w*|core web vitals|lcp|inp|search (apis?|endpoints?|results?)|(csv|bulk|data) exports?|bulk|unbounded|(returns?|lists?|fetch(es)?|loads?) (all|every)( the)? \w+|websites?|web ?sites?|(home|landing) ?pages?|web fonts?)\b/i;
const PERF_FILES = /(^|\/)(vite|webpack|rollup|next|astro)\.config\.[cm]?[jt]s$|(^|\/)(db|queries|sql)\/|\.sql$/i;
/** "No UI changes", "not a performance fix": said to rule a check out, not in. */
const RULED_OUT = /\b(no|not( an?)?|without( any)?|nothing (in|on) the)\s+(user[- ]facing |visual )?(ui|user interface|performance|perf|visual)( changes?| work| impact)?\b/gi;

// Plain docs: a page people read on GitHub, not one a site serves (.mdx renders as UI, so it isn't here).
const DOC_FILES = /\.(md|markdown|txt|rst|adoc)$/i;

/** Which auditors a change needs, from its words and the files it lists or touches. */
export function checkNeeds(texts: string[], files: string[]): CheckNeeds {
  // A change to docs and tests alone renders nothing and runs nothing users wait on, even when it is about
  // a website: run 53's README task went to both auditors for saying "website", and both found nothing to read.
  if (files.length > 0 && files.every((f) => DOC_FILES.test(f) || isTestPath(f))) return { ui: false, performance: false };
  const said = texts.map((t) => inScopeText(t).replace(RULED_OUT, " "));
  return {
    ui: said.some((t) => UI_WORDS.test(t)) || files.some((f) => UI_FILES.test(f) && !isTestPath(f)),
    performance: said.some((t) => PERF_WORDS.test(t)) || files.some((f) => PERF_FILES.test(f)),
  };
}

/**
 * The checks a task goes through after it's built, in order: QA, then the
 * auditors it needs (security for high risk, accessibility for UI work,
 * performance for anything that could get slower), then the code review.
 * A check whose role isn't hired is skipped, and the card says so.
 */
export function checkRoute(risk: TaskSpec["risk"], hired: ReadonlySet<CheckGate>, needs: CheckNeeds = { ui: false, performance: false }): CheckStep[] {
  const wanted: Record<CheckGate, boolean> = { qa: true, security: risk === "high", accessibility: needs.ui, performance: needs.performance, review: true };
  return GATE_ORDER.filter((gate) => wanted[gate]).map((gate) => ({ gate, status: hired.has(gate) ? "pending" : "skipped" }));
}

export const GATE_LABEL: Record<CheckGate, string> = {
  qa: "QA",
  security: "Security",
  accessibility: "Accessibility",
  performance: "Performance",
  review: "Review",
};

/** Test files, in the usual places and names across languages. */
export function isTestPath(path: string): boolean {
  return (
    /(^|\/)(__tests__|tests?|spec|specs|e2e)\//i.test(path) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/i.test(path) ||
    /(^|\/)test_[^/]+\.py$|_test\.(py|go)$/i.test(path) ||
    /Tests?\.(java|kt|cs)$/.test(path)
  );
}

/** Tests that exist on the base branch and this branch removes: deleted, or moved out of a test path. */
export function removedTests(changes: FileChange[]): string[] {
  return changes.flatMap((c) => {
    if (c.status.startsWith("D") && isTestPath(c.path)) return [c.path];
    if (c.status.startsWith("R") && c.from && isTestPath(c.from) && !isTestPath(c.path)) return [`${c.from} → ${c.path}`];
    return [];
  });
}

/** How the spec reads to the builder (in their assignment and get_my_task). */
export function specText(spec: TaskSpec): string {
  return [
    `Goal: ${spec.goal}`,
    `Risk: ${spec.risk}${spec.riskReasons.length > 0 ? ` (${spec.riskReasons.map((r) => RISK_LABEL[r]).join(", ")})` : ""}`,
    "",
    "Acceptance criteria (answer each one, by number, when you open the pull request):",
    ...spec.acceptance.map((a, i) => `${i + 1}. ${a}`),
    ...(spec.edgeCases.length > 0 ? ["", "Edge cases to handle:", ...spec.edgeCases.map((e) => `- ${e}`)] : []),
    ...(spec.files.length > 0 ? ["", `Start with: ${spec.files.join(", ")}`] : []),
    ...(spec.rules.length > 0 ? ["", "Repo rules that apply:", ...spec.rules.map((r) => `- ${r}`)] : []),
  ].join("\n");
}

/** The spec and its evidence, for the pull request body. */
export function prSection(spec: TaskSpec, report: BuildReport): string {
  const byIndex = new Map(report.criteria.map((c) => [c.criterion, c]));
  return [
    "## Acceptance criteria",
    ...spec.acceptance.map((a, i) => {
      const c = byIndex.get(i + 1);
      return `- [${c?.met ? "x" : " "}] ${a}${c ? ` — ${c.evidence.trim()}` : ""}`;
    }),
    "",
    "## How it was tested",
    report.tested.commands.length > 0 ? report.tested.commands.map((c) => `- \`${c}\``).join("\n") : `Not tested: ${report.tested.skipReason}`,
    "",
    `Risk: **${spec.risk}**${spec.riskReasons.length > 0 ? ` (${spec.riskReasons.map((r) => RISK_LABEL[r]).join(", ")})` : ""}${spec.raisedBecause ? `. ${spec.raisedBecause}` : ""}`,
  ].join("\n");
}

/**
 * The test files QA owns after a round: what it owned before, minus what it
 * deleted or renamed away, plus what it wrote now (with their new ids).
 */
export function ownedAfter(before: Record<string, string> | undefined, changes: FileChange[], ids: Record<string, string | null>): Record<string, string> {
  const gone = new Set(changes.flatMap((c) => (c.status.startsWith("D") ? [c.path] : c.from ? [c.from] : [])));
  const kept = Object.entries(before ?? {}).filter(([path]) => !gone.has(path));
  const added = Object.entries(ids).filter((e): e is [string, string] => e[1] !== null);
  return Object.fromEntries([...kept, ...added]);
}

/** Findings that block a task: it can't be approved while one is open. */
export const BLOCKING: readonly ReviewSeverity[] = ["critical", "required"];

/**
 * A review's verdict has to match its findings: no approval over a critical or
 * required finding, no request for changes without one, and every blocking
 * finding says what to do. Returns what's wrong, or null.
 */
export function checkReview(review: { verdict: "approve" | "request_changes"; findings: ReviewFinding[] }): string | null {
  const blocking = review.findings.filter((f) => BLOCKING.includes(f.severity));
  if (review.verdict === "approve" && blocking.length > 0) {
    return `You can't approve with ${blocking.length === 1 ? "a" : blocking.length} ${blocking.map((f) => f.severity).join(" and ")} finding${blocking.length === 1 ? "" : "s"} open. Request changes, or lower the severity if it really doesn't block the merge.`;
  }
  if (review.verdict === "request_changes" && blocking.length === 0) {
    return "Requesting changes needs at least one critical or required finding: the change the builder must make. If everything left is optional or a nit, approve.";
  }
  const unsafe = review.findings.find((f) => !safeRepoPath(f.file) || /^\.(git|cubicle)(\/|$)/.test(f.file));
  if (unsafe) return `"${unsafe.file}" isn't a path in the repo. Use the repo-relative path, like src/app.ts.`;
  const noFix = blocking.find((f) => (f.fix?.trim().length ?? 0) < 3);
  if (noFix) return `Say how to fix the ${noFix.severity} finding in ${noFix.file}: "${noFix.issue}". The builder needs to know what to change.`;
  return null;
}

/** One finding as a line: "required · correctness · src/a.ts:12: … Fix: …". */
export function findingLine(f: ReviewFinding): string {
  return `${f.severity} · ${f.axis} · ${f.file}${f.line ? `:${f.line}` : ""}: ${f.issue}${f.fix ? ` Fix: ${f.fix}` : ""}`;
}
