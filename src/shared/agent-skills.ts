// Which skills each agent gets. The skills are Cubicle's editions of
// addyosmani/agent-skills, frontend-design of Leonxlnx/taste-skill and
// design-directions of VoltAgent/awesome-design-md (in agent-skills/ at the
// repo root, all MIT): each is
// a SKILL.md that Claude Code loads on demand, so an agent pays for a skill's
// full text only in the turn it uses it. This file is the one list of who gets
// what; the briefs, the Claude Code adapter and the agent drawer all read it.
// Pure, shared by server and UI.
import type { Skill } from "./skills.js";
import type { Agent } from "./types.js";

export const AGENT_SKILLS = {
  "planning-and-task-breakdown": { title: "Planning and task breakdown", use: "before you create tasks: slicing, sizing and writing each spec" },
  "api-and-interface-design": { title: "API and interface design", use: "when a task adds or changes an API, a module boundary or a shared type" },
  "incremental-implementation": { title: "Incremental implementation", use: "for every task: thin slices, a commit per tested slice, and staying in scope" },
  "test-driven-development": { title: "Test-driven development", use: "when you change behaviour or fix a bug: the failing test comes first" },
  "debugging-and-error-recovery": { title: "Debugging and error recovery", use: "when a test, build or run fails and the cause isn't obvious" },
  "code-simplification": { title: "Code simplification", use: "for refactors, and to keep your own change as simple as it can be" },
  "frontend-ui-engineering": { title: "Frontend UI engineering", use: "when you build or change anything people see and click" },
  "frontend-design": { title: "Frontend design", use: "when you build or restyle a page people look at, or the project has no design system yet: a design read, one visual direction, no AI tells" },
  "design-directions": { title: "Design directions", use: "right after the design read: 16 visual directions to pick from on purpose, or to match a site the task names" },
  "accessibility-engineering": { title: "Accessibility engineering", use: "when a change touches what people see, type in or navigate" },
  "security-and-hardening": { title: "Security and hardening", use: "when a change handles untrusted input, sign-in, secrets, data or dependencies" },
  "observability-and-instrumentation": { title: "Observability", use: "when a change adds I/O, retries, background jobs or error paths" },
  "ci-cd-and-automation": { title: "CI and automation", use: "when you change CI, build scripts or dependency setup" },
  "documentation-and-adrs": { title: "Documentation and ADRs", use: "when you write docs, guides or a decision record" },
  "test-engineering": { title: "Test engineering", use: "when you write tests against a spec, and to spot a bar quietly lowered" },
  "code-review-and-quality": { title: "Code review", use: "for every review: what to read first, what to check, how to rate it" },
  "performance-optimization": { title: "Performance", use: "when a change could make something slower, or a task is about speed" },
} as const;

export type AgentSkill = keyof typeof AGENT_SKILLS;
export const AGENT_SKILL_NAMES = Object.keys(AGENT_SKILLS) as AgentSkill[];

/** Every builder, whatever their specialty. */
const BUILDER_CORE: AgentSkill[] = ["incremental-implementation", "test-driven-development", "debugging-and-error-recovery", "code-simplification"];

/** What each specialty adds to the core. */
const BY_SPECIALTY: Record<Skill, AgentSkill[]> = {
  frontend: ["frontend-ui-engineering", "frontend-design", "design-directions", "accessibility-engineering"],
  backend: ["api-and-interface-design", "security-and-hardening", "observability-and-instrumentation"],
  testing: ["test-engineering"],
  devops: ["ci-cd-and-automation", "security-and-hardening"],
  docs: ["documentation-and-adrs"],
};

const BY_ROLE: Record<Exclude<Agent["role"], "worker">, AgentSkill[]> = {
  lead: ["planning-and-task-breakdown", "api-and-interface-design"],
  qa: ["test-engineering", "test-driven-development", "debugging-and-error-recovery"],
  reviewer: ["code-review-and-quality", "code-simplification"],
  security: ["security-and-hardening"],
  accessibility: ["accessibility-engineering"],
  performance: ["performance-optimization"],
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

