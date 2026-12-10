// A fresh team: one lead and N workers, nobody working yet. Each worker seat
// gets a default name and specialty, which the config's `team` can override.
import { CHECKERS, type CheckerRole } from "../../shared/checkers.js";
import { LEAD_NAME, WORKER_NAMES } from "../../shared/names.js";
import type { TeamMember } from "../../shared/schemas.js";
import { DEFAULT_SKILLS, type Skill } from "../../shared/skills.js";
import type { Agent, TeamState } from "../../shared/types.js";

function makeAgent(id: string, name: string, role: Agent["role"], skill: Agent["skill"] = null, model: string | null = null): Agent {
  return {
    id,
    name,
    role,
    skill,
    model,
    paused: false,
    status: "off",
    activity: null,
    taskId: null,
    branch: null,
    sessionId: null,
    costUsd: 0,
    turns: 0,
  };
}

/** Worker seats: `team` when given, else `workers` default seats. */
export interface Seat {
  name: string;
  skill: Skill;
  model: string | null;
}

export function workerSeats(workers: number, team?: TeamMember[]): Seat[] {
  const count = team?.length ?? workers;
  return Array.from({ length: count }, (_, i) => ({
    name: team?.[i]?.name ?? WORKER_NAMES[i] ?? `Worker${i + 1}`,
    skill: team?.[i]?.skill ?? DEFAULT_SKILLS[i] ?? "frontend",
    model: team?.[i]?.model ?? null,
  }));
}

/** A new worker for a seat. */
export function makeWorker(seat: Seat): Agent {
  return makeAgent(seat.name.toLowerCase(), seat.name, "worker", seat.skill, seat.model);
}

/** A checker (QA, an auditor, the reviewer), when hired. */
export function makeChecker(role: CheckerRole, hire: { name: string; model?: string }): Agent {
  return makeAgent(hire.name.toLowerCase(), hire.name, role, null, hire.model ?? null);
}

type CheckerHire = { enabled: boolean; name: string; model?: string };

/**
 * Who checks the work: each checker as the config says, or hired when the
 * config doesn't mention them (ADR 029). Routing sends a task only to the
 * checkers it needs, so a hired auditor with nothing to read costs nothing.
 */
export function hiredCheckers(config: Partial<Record<CheckerRole, CheckerHire | undefined>>): Record<CheckerRole, CheckerHire> {
  return Object.fromEntries(CHECKERS.map((c) => [c.role, config[c.role] ?? { enabled: true, name: c.name }])) as Record<CheckerRole, CheckerHire>;
}

export function initialState(
  repoName: string,
  workers: number,
  demo: boolean,
  team?: TeamMember[],
  checkers: Partial<Record<CheckerRole, CheckerHire>> = {},
): TeamState {
  const hired = CHECKERS.flatMap((c) => {
    const hire = checkers[c.role];
    return hire?.enabled ? [makeChecker(c.role, hire)] : [];
  });
  return {
    repoName,
    running: false,
    demo,
    agents: [
      makeAgent("lead", LEAD_NAME, "lead"),
      ...workerSeats(workers, team).map(makeWorker),
      ...hired,
    ],
    tasks: [],
    messages: [],
    actionItems: [],
    log: [],
  };
}
