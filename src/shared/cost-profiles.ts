// How much each role spends: which Claude model runs its turns and how hard
// it thinks. The profile is a setting (costProfile); a model you pick for a
// seat, the lead or the whole team always wins over it. Pure data plus one
// pure function, shared by the server and the Settings window.
//
// The idea: keep the strongest model where one decision steers a lot of work
// (the lead's plan, the last review, a security audit), and give the bulk
// work (building, testing, routine audits) a cheaper model at medium effort.
// Cubicle's own checks verify that work, and a builder whose work is sent
// back tries again at a higher effort, so thinking goes where a check has
// shown the task is hard.
import type { Role } from "./types.js";

export const COST_PROFILES = ["balanced", "economy", "max"] as const;
export type CostProfile = (typeof COST_PROFILES)[number];

/** Claude Code's effort levels, lowest first. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

interface RoleSpend {
  /** A Claude Code model alias, so it follows each new release. */
  model: string;
  /** Effort for a first attempt; builders step up one level per send-back, to `ceiling`. */
  effort: Effort;
  ceiling?: Effort;
}

/** What each profile gives each role. Max is left out: it passes neither flag, which is Cubicle before profiles. */
export const PROFILE_TABLE: Record<Exclude<CostProfile, "max">, Record<Role, RoleSpend>> = {
  balanced: {
    lead: { model: "opus", effort: "high" },
    worker: { model: "sonnet", effort: "medium", ceiling: "high" },
    qa: { model: "sonnet", effort: "medium" },
    reviewer: { model: "opus", effort: "medium" },
    security: { model: "opus", effort: "high" },
    accessibility: { model: "sonnet", effort: "medium" },
    performance: { model: "sonnet", effort: "medium" },
  },
  economy: {
    lead: { model: "sonnet", effort: "high" },
    worker: { model: "sonnet", effort: "low", ceiling: "high" },
    qa: { model: "sonnet", effort: "low" },
    reviewer: { model: "sonnet", effort: "medium" },
    security: { model: "opus", effort: "medium" },
    accessibility: { model: "sonnet", effort: "low" },
    performance: { model: "sonnet", effort: "low" },
  },
};

/** What the Settings window says about each profile. */
export const PROFILE_INFO: Record<CostProfile, { label: string; help: string }> = {
  balanced: {
    label: "Balanced (recommended)",
    help: "Opus plans, does the last review and audits security. Sonnet builds, tests and does the other audits, at medium effort. Work that's sent back is redone at high effort.",
  },
  economy: {
    label: "Economy",
    help: "Sonnet for everyone but the security audit, at low effort, stepping up each time work is sent back. For small, well-tested repos.",
  },
  max: {
    label: "Max",
    help: "Every agent on the team model (or Claude Code's default), at Claude Code's default effort. The most thorough, and the most expensive.",
  },
};

export interface TurnSpend {
  /** The --model to pass, or null to leave it to Claude Code. */
  model: string | null;
  /** The --effort to pass, or null to leave it to Claude Code. */
  effort: Effort | null;
}

/**
 * The model and effort for one turn. `agentModel` is a model set for this
 * agent (its seat, the lead's or a checker's), `teamModel` the one for the
 * whole team: either wins over the profile's model. `sendBacks` is how many
 * times this agent's current task has come back to it from QA or a review;
 * only builders step up on it.
 */
export function turnSpend(input: {
  role: Role;
  profile?: CostProfile;
  agentModel?: string | null;
  teamModel?: string | null;
  sendBacks?: number;
}): TurnSpend {
  const chosen = input.agentModel?.trim() || input.teamModel?.trim() || null;
  if (!input.profile || input.profile === "max") return { model: chosen, effort: null };
  const spend = PROFILE_TABLE[input.profile][input.role];
  return { model: chosen ?? spend.model, effort: stepUp(spend.effort, input.role === "worker" ? (input.sendBacks ?? 0) : 0, spend.ceiling) };
}

function stepUp(effort: Effort, steps: number, ceiling: Effort = effort): Effort {
  const top = EFFORTS.indexOf(ceiling);
  return EFFORTS[Math.min(EFFORTS.indexOf(effort) + Math.max(0, steps), Math.max(top, EFFORTS.indexOf(effort)))]!;
}
