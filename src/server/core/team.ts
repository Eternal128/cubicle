// A fresh team: one lead and N workers, nobody working yet. Each worker seat
// gets a default name and specialty, which the config's `team` can override.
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

/** The QA tester, when hired. */
export function makeQa(qa: { name: string; model?: string }): Agent {
  return makeAgent(qa.name.toLowerCase(), qa.name, "qa", null, qa.model ?? null);
}

/** The code reviewer, when hired. */
export function makeReviewer(reviewer: { name: string; model?: string }): Agent {
  return makeAgent(reviewer.name.toLowerCase(), reviewer.name, "reviewer", null, reviewer.model ?? null);
}

export function initialState(
  repoName: string,
  workers: number,
  demo: boolean,
  team?: TeamMember[],
  qa?: { enabled: boolean; name: string; model?: string },
  reviewer?: { enabled: boolean; name: string; model?: string },
): TeamState {
  return {
    repoName,
    running: false,
    demo,
    agents: [
      makeAgent("lead", LEAD_NAME, "lead"),
      ...workerSeats(workers, team).map(makeWorker),
      ...(qa?.enabled ? [makeQa(qa)] : []),
      ...(reviewer?.enabled ? [makeReviewer(reviewer)] : []),
    ],
    tasks: [],
    messages: [],
    actionItems: [],
    log: [],
  };
}
