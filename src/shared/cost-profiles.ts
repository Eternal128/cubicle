// How much each role spends: which Claude model runs its turns and how hard
// it thinks. The profile is a setting (costProfile); a model you pick for a
// seat, the lead or the whole team always wins over it. Pure data plus one
// pure function, shared by the server and the Settings window.
//
// The idea: keep the strongest model for the security audit, where a miss
// costs most, and give the rest of the work a cheaper model. Cubicle's own
// checks verify that work, and a builder whose work is sent back tries again
// at a higher effort, so thinking goes where a check has shown the task is
// hard. On the gate benchmark, Economy (the default) was clean on 12 of 12
// tasks for 56% of what every agent on Opus cost; Balanced, which also keeps
// Opus for the lead and the reviewer, was clean too, for 72%.
import type { Role } from "./types.js";

/** The default first: Economy, measured in bench/gates/RESULTS.md (Runs 4 to 6). */
export const COST_PROFILES = ["economy", "balanced", "max"] as const;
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
  economy: {
    label: "Economy (recommended)",
    help: "Sonnet for everyone but the security audit, which stays on Opus. Builders start at low effort and step up each time work is sent back. On Cubicle's benchmark it did every task Max did, for about half the cost.",
  },
  balanced: {
    label: "Balanced",
    help: "Opus also plans and does the last review. Sonnet builds, tests and does the other audits, at medium effort, and redoes sent-back work at high effort. About 70% of Max's cost.",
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
 * times this agent's current task has come back to it from QA, a review or a
 * person's comments; only builders step up on it.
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

/** What the stream parser says when Claude Code stops a turn at its spending cap. The orchestrator recognises it to give the lead a fresh session. */
export const TURN_CAP_MESSAGE = "Hit this turn's spending cap";
