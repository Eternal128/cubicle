// What each worker is best at. Every worker can do any task, but the lead
// sends work to the specialist when one is free, and each worker's brief says
// where they're strongest. Pure, shared by server and UI.

export const SKILLS = {
  frontend: { title: "Frontend", focus: "UI, pages, components, styling and accessibility: anything people see and click" },
  backend: { title: "Backend", focus: "APIs, data, business logic, auth and server code" },
  testing: { title: "Testing", focus: "tests, coverage, bug hunts and making flaky things reliable" },
  devops: { title: "DevOps", focus: "builds, CI, deploys, config, scripts and dependencies" },
  docs: { title: "Docs", focus: "READMEs, guides, examples and developer experience" },
} as const;

export type Skill = keyof typeof SKILLS;
export const SKILL_KEYS = Object.keys(SKILLS) as Skill[];

/** The default team's specialties, in hiring order: Ada, Linus, Grace, Alan, ... */
export const DEFAULT_SKILLS: Skill[] = ["frontend", "backend", "testing", "devops", "docs", "frontend", "backend", "testing"];

// Checked in this order: "Add tests for the checkout API" is a testing task first.
const KEYWORDS: [Skill, RegExp][] = [
  ["testing", /\b(tests?|testing|coverage|e2e|flaky|regression|bug hunt)\b/],
  ["docs", /\b(readme|docs?|documentation|guide|contributing|changelog|tutorial)\b/],
  ["devops", /\b(ci|deploy\w*|docker\w*|pipeline|build|workflow|dependenc\w+|lint\w*|config\w*|scripts?|release)\b/],
  ["backend", /\b(api|endpoints?|database|db|schema|server|auth\w*|login|sign ?up|webhooks?|queue|cache|shipping|estimate|payments?|orders?|model)\b/],
  ["frontend", /\b(ui|pages?|buttons?|toggle|dark mode|theme|css|styles?|styling|layout|components?|forms?|header|footer|navbar|menu|modal|responsive|accessib\w+|animation|icons?)\b/],
];

/** The specialty a task needs most, from its words; null when it could be anyone's. */
export function skillFor(text: string): Skill | null {
  const t = text.toLowerCase();
  return KEYWORDS.find(([, re]) => re.test(t))?.[0] ?? null;
}

/**
 * Which of these tasks a worker should take: the first one that needs their
 * specialty, otherwise the first one that suits nobody in particular,
 * otherwise simply the first (better a generalist than an idle worker).
 */
export function pickTaskFor<T extends { title: string; description: string }>(skill: Skill | null, tasks: T[]): T | undefined {
  const needs = tasks.map((t) => skillFor(`${t.title} ${t.description}`));
  const i = needs.findIndex((s) => s !== null && s === skill);
  if (i >= 0) return tasks[i];
  const j = needs.findIndex((s) => s === null);
  return j >= 0 ? tasks[j] : tasks[0];
}

export function skillTitle(skill: Skill | null | undefined): string {
  return skill ? SKILLS[skill].title : "Generalist";
}
