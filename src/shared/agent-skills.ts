// Which skills each agent gets. The skills are Cubicle's editions of other
// people's agent skills (in agent-skills/ at the repo root, each folder with its
// source's licence, all MIT or Apache-2.0): addyosmani/agent-skills for the
// engineering core, Leonxlnx/taste-skill, VoltAgent/awesome-design-md,
// anthropics/skills and vercel-labs for design and the web, obra/superpowers
// for testing and verification, wshobson/agents for backend, security and
// accessibility depth. Each is a SKILL.md that Claude Code loads on demand, so
// an agent pays for a skill's full text only in the turn it uses it. This file
// is the one list of who gets what; the briefs, the Claude Code adapter and the
// agent drawer all read it. Pure, shared by server and UI.
import type { Skill } from "./skills.js";
import type { Agent } from "./types.js";

export const AGENT_SKILLS = {
  "planning-and-task-breakdown": { title: "Planning and task breakdown", use: "before you create tasks: slicing, sizing and writing each spec" },
  "spec-writing": { title: "Spec writing", use: "when you turn a request into tasks: a spec with testable acceptance criteria, then vertical-slice tasks a builder can finish without asking" },
  "api-and-interface-design": { title: "API and interface design", use: "when a task adds or changes an API, a module boundary or a shared type" },
  "installed-source": { title: "Installed source", use: "before you call a library or framework API: read the installed version's types, README and changelog, not your memory" },
  "deprecation-and-migration": { title: "Deprecation and migration", use: "when you replace, rename or remove something others use: find every consumer, keep public contracts, move callers in green steps" },
  "release-readiness": { title: "Release readiness", use: "when a change is risky to ship or adds config, a migration or a job: a kill switch, config checked at startup, ship notes with a true rollback" },
  "incremental-implementation": { title: "Incremental implementation", use: "for every task: thin slices, a commit per tested slice, and staying in scope" },
  "test-driven-development": { title: "Test-driven development", use: "when you change behaviour or fix a bug: the failing test comes first" },
  "debugging-and-error-recovery": { title: "Debugging and error recovery", use: "when a test, build or run fails and the cause isn't obvious" },
  "code-simplification": { title: "Code simplification", use: "for refactors, and to keep your own change as simple as it can be" },
  "frontend-ui-engineering": { title: "Frontend UI engineering", use: "when you build or change anything people see and click" },
  "frontend-design": { title: "Frontend design", use: "when you build or restyle a page people look at, or the project has no design system yet: a design read, one visual direction, no AI tells" },
  "design-directions": { title: "Design directions", use: "right after the design read: 17 visual directions to pick from on purpose, or to match a site the task names" },
  "style-recipes": { title: "Style recipes", use: "when a page goes all the way into one style: minimalism, industrial brutalism, soft glass or kinetic editorial, with tokens and bans" },
  "visual-polish": { title: "Visual polish", use: "once the layout works: depth, shadows, radii, spacing rhythm, component finish and motion curves that make a page feel made by a studio" },
  "site-navigation": { title: "Site navigation", use: "when a page has a site header or nav: design it with the hero, the wordmark, 3-5 links in the visitor's words, the current page, sticky rules and the phone menu" },
  "site-completeness": { title: "Site completeness", use: "when you build a new site or page: the sections its kind needs from true facts, drawn pictures, a bundled icon pack, web fonts, a motion recipe, footer, head tags, favicon and 404" },
  "motion-craft": { title: "Motion craft", use: "when you add or review animation: whether to animate at all, durations, curves, origins, and what to remove" },
  "craft-floor": { title: "Craft floor", use: "as the last gate before a UI pull request, and to score one in review: the measurable quality floor and a short scored audit" },
  "interface-craft": { title: "Interface craft", use: "for every page or component people use: the interaction, form, content and motion details that separate good UI from generated UI" },
  "design-review": { title: "Design review", use: "before you open a UI pull request, and when you review one: plan against the brief, the five default looks AI falls into, one bold move" },
  "redesign-audit": { title: "Redesign audit", use: "when a task improves an existing page: audit first, keep what must stay, fix in order and stop when it is enough" },
  "ui-stress-test": { title: "UI stress test", use: "when a component renders data: feed it realistic worst cases (long names, zero, one, huge counts, missing fields, other scripts) and see what breaks" },
  "plain-writing": { title: "Plain writing", use: "for interface copy, docs and task specs: words that say what happens, and the AI-writing tells to cut" },
  "react-performance": { title: "React performance", use: "in React projects: waterfalls, bundle size, re-renders and rendering rules, ordered by impact" },
  "react-composition": { title: "React composition", use: "in React projects, when a component grows props or variants: compound components, providers and explicit variants" },
  "aria-patterns": { title: "ARIA patterns", use: "when a change builds or touches a widget (dialog, menu, tabs, combobox, toast...): its role, name, states and keys, checked from the code" },
  "accessibility-engineering": { title: "Accessibility engineering", use: "when a change touches what people see, type in or navigate" },
  "security-and-hardening": { title: "Security and hardening", use: "when a change handles untrusted input, sign-in, secrets, data or dependencies" },
  "database-design": { title: "Database design", use: "when a change touches a schema, a migration, an index or a query: constraints, indexes, safe migrations and query shape" },
  "backend-reliability": { title: "Backend reliability", use: "when a change calls something outside, writes data or runs a job: validation at every layer, timeouts, retries, idempotency, failure tests" },
  "threat-modeling": { title: "Threat modeling", use: "when a change touches auth, money, files or user data: a short STRIDE pass from data flow to mitigations and tests" },
  "postgres-performance": { title: "Postgres performance", use: "when a change adds or changes SQL on Postgres: indexes, N+1, pagination, locks and reading EXPLAIN, by impact" },
  "security-review": { title: "Security review", use: "for every security review: trace attacker input to a sink, check it is exploitable, report with confidence, and know what not to flag" },
  "observability-and-instrumentation": { title: "Observability", use: "when a change adds I/O, retries, background jobs or error paths" },
  "ci-cd-and-automation": { title: "CI and automation", use: "when you change CI, build scripts or dependency setup" },
  "documentation-and-adrs": { title: "Documentation and ADRs", use: "when you write docs, guides or a decision record" },
  "test-quality": { title: "Test quality", use: "whenever you write or review a test: name the break it catches, no mirror assertions, mocks that earn their place, the mutation check" },
  "verification-before-done": { title: "Verification before done", use: "before you say anything is done, fixed or passing: run the command that proves it and quote the result" },
  "receiving-review": { title: "Receiving review", use: "when a task comes back from review, QA or an audit: check each finding, fix or push back with reasons, reply per finding" },
  "flaky-tests": { title: "Flaky tests", use: "when a test passes and fails without a code change, or a test waits on time: find the cause, wait for conditions, inject the clock" },
  "e2e-testing": { title: "End-to-end testing", use: "when the project already runs end-to-end tests (Playwright or similar): locate by role, no fixed waits, isolated runs" },
  "bug-hunt": { title: "Bug hunt", use: "when you review a diff for bugs: every file against a fixed list, silent failures, and only findings you have confirmed" },
  "test-engineering": { title: "Test engineering", use: "when you write tests against a spec, and to spot a bar quietly lowered" },
  "code-review-and-quality": { title: "Code review", use: "for every review: what to read first, what to check, how to rate it" },
  "performance-optimization": { title: "Performance", use: "when a change could make something slower, or a task is about speed" },
} as const;

export type AgentSkill = keyof typeof AGENT_SKILLS;
export const AGENT_SKILL_NAMES = Object.keys(AGENT_SKILLS) as AgentSkill[];

/** Every builder, whatever their specialty. */
const BUILDER_CORE: AgentSkill[] = ["incremental-implementation", "test-driven-development", "test-quality", "flaky-tests", "verification-before-done", "debugging-and-error-recovery", "code-simplification", "receiving-review", "installed-source", "deprecation-and-migration", "documentation-and-adrs", "security-and-hardening"];

/** What each specialty adds to the core. */
const BY_SPECIALTY: Record<Skill, AgentSkill[]> = {
  frontend: [
    "frontend-ui-engineering",
    "frontend-design",
    "design-directions",
    "style-recipes",
    "visual-polish",
    "site-navigation",
    "site-completeness",
    "interface-craft",
    "motion-craft",
    "design-review",
    "craft-floor",
    "redesign-audit",
    "plain-writing",
    "ui-stress-test",
    "aria-patterns",
    "accessibility-engineering",
    "react-performance",
    "react-composition",
  ],
  backend: ["api-and-interface-design", "database-design", "postgres-performance", "backend-reliability", "security-and-hardening", "threat-modeling", "observability-and-instrumentation", "release-readiness", "ci-cd-and-automation"],
  testing: ["test-engineering", "e2e-testing", "flaky-tests"],
  devops: ["ci-cd-and-automation", "release-readiness", "flaky-tests", "security-and-hardening"],
  docs: ["documentation-and-adrs", "plain-writing", "api-and-interface-design"],
};

const BY_ROLE: Record<Exclude<Agent["role"], "worker">, AgentSkill[]> = {
  lead: ["planning-and-task-breakdown", "spec-writing", "api-and-interface-design", "threat-modeling", "plain-writing"],
  qa: ["test-engineering", "test-quality", "ui-stress-test", "e2e-testing", "flaky-tests", "bug-hunt", "test-driven-development", "debugging-and-error-recovery", "verification-before-done"],
  reviewer: [
    "code-review-and-quality",
    "bug-hunt",
    "code-simplification",
    "test-quality",
    "design-review",
    "craft-floor",
    "interface-craft",
    "site-navigation",
    "site-completeness",
    "motion-craft",
    "redesign-audit",
    "ui-stress-test",
    "database-design",
    "backend-reliability",
  ],
  security: ["security-and-hardening", "security-review", "threat-modeling", "bug-hunt"],
  accessibility: ["accessibility-engineering", "aria-patterns", "interface-craft"],
  performance: ["performance-optimization", "react-performance", "postgres-performance", "database-design"],
};

/** The skills this agent can load, most specific first: a frontend builder's frontend skills before the core. */
export function skillsFor(agent: Pick<Agent, "role" | "skill">): AgentSkill[] {
  if (agent.role !== "worker") return BY_ROLE[agent.role];
  const own = agent.skill ? BY_SPECIALTY[agent.skill] : [];
  return [...own, ...BUILDER_CORE.filter((s) => !own.includes(s))];
}

/** The name Claude Code gives a skill from Cubicle's pack: "cubicle:<skill>". */
export const SKILL_PACK_NAME = "cubicle";
export const packSkillId = (skill: AgentSkill): string => `${SKILL_PACK_NAME}:${skill}`;

