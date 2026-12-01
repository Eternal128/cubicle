// A fresh team: one lead and N workers, nobody working yet.
import { LEAD_NAME, WORKER_NAMES } from "../../shared/names.js";
import type { Agent, TeamState } from "../../shared/types.js";

function makeAgent(id: string, name: string, role: Agent["role"]): Agent {
  return { id, name, role, status: "off", activity: null, taskId: null, branch: null, sessionId: null, costUsd: 0, turns: 0 };
}

export function initialState(repoName: string, workers: number, demo: boolean): TeamState {
  return {
    repoName,
    running: false,
    demo,
    agents: [
      makeAgent("lead", LEAD_NAME, "lead"),
      ...WORKER_NAMES.slice(0, workers).map((name) => makeAgent(name.toLowerCase(), name, "worker")),
    ],
    tasks: [],
    messages: [],
    actionItems: [],
    log: [],
  };
}
