// Changing the team while Cubicle runs: who's added, who leaves, who
// changes specialty or model. Pure, so the rules are unit-tested; the store
// and orchestrator apply the result.
import { configSchema, type CubicleConfig, type Settings } from "../../shared/schemas.js";
import type { Agent, Task } from "../../shared/types.js";
import type { AgentRuntime } from "../runtime/types.js";
import type { Orchestrator } from "./orchestrator.js";
import type { Store } from "./store.js";
import { makeWorker } from "./team.js";
import { isActive } from "./tasks.js";

export interface TeamChange {
  /** The new worker list, in seat order. Kept workers keep their sessions, spend and tasks. */
  workers: Agent[];
  added: Agent[];
  removed: Agent[];
}

/**
 * Plans the new team. A worker is matched by name, so renaming is leaving and
 * joining. Throws a sentence the human can act on when a worker who's in the
 * middle of a task would be removed.
 */
export function planTeamChange(current: Agent[], tasks: Task[], seats: Settings["team"]): TeamChange {
  const byId = new Map(current.filter((a) => a.role === "worker").map((a) => [a.id, a]));
  const workers = seats.map((seat) => {
    const existing = byId.get(seat.name.toLowerCase());
    const model = seat.model?.trim() || null;
    return existing ? { ...existing, skill: seat.skill, model } : makeWorker({ name: seat.name, skill: seat.skill, model });
  });
  const keep = new Set(workers.map((w) => w.id));
  const removed = [...byId.values()].filter((w) => !keep.has(w.id));
  for (const worker of removed) {
    const task = worker.taskId ? tasks.find((t) => t.id === worker.taskId) : undefined;
    if (task && isActive(task.status)) {
      throw new Error(`${worker.name} is working on "${task.title}". Let them finish (or pause them and move the task) before removing them.`);
    }
  }
  return { workers, added: workers.filter((w) => !byId.has(w.id)), removed };
}

/** The Settings form's starting values, from the live team and the config. */
export function currentSettings(
  agents: Agent[],
  config: { model?: string; turnBudgetUsd: number; agentBudgetUsd: number; workerAllowedTools: string[]; officeName?: string },
): Settings {
  return {
    team: agents
      .filter((a) => a.role === "worker")
      .map((a) => ({ name: a.name, skill: a.skill ?? "frontend", ...(a.model ? { model: a.model } : {}) })),
    ...(config.model ? { model: config.model } : {}),
    turnBudgetUsd: config.turnBudgetUsd,
    agentBudgetUsd: config.agentBudgetUsd,
    workerAllowedTools: [...config.workerAllowedTools],
    ...(config.officeName ? { officeName: config.officeName } : {}),
  };
}

/** The config file's contents for these settings, keeping anything Settings doesn't edit. */
export function configFor(settings: Settings, previous: CubicleConfig): CubicleConfig {
  const result = configSchema.safeParse({
    ...(previous.baseBranch ? { baseBranch: previous.baseBranch } : {}),
    workers: settings.team.length,
    team: settings.team.map((m) => ({ name: m.name, skill: m.skill, ...(m.model?.trim() ? { model: m.model.trim() } : {}) })),
    ...(settings.model?.trim() ? { model: settings.model.trim() } : {}),
    turnBudgetUsd: settings.turnBudgetUsd,
    agentBudgetUsd: settings.agentBudgetUsd,
    workerAllowedTools: settings.workerAllowedTools,
    ...(settings.officeName?.trim() ? { officeName: settings.officeName.trim() } : {}),
  });
  if (!result.success) throw new Error(result.error.issues.map((i) => i.message).join(" "));
  return result.data;
}

/**
 * Applies new settings to the running team, all or nothing: the team
 * changes, budgets, model and office name take effect at once (agents
 * already mid-turn finish that turn the old way). Returns the new config so
 * the caller can save it.
 */
export function applySettings(
  deps: { store: Store; orchestrator: Orchestrator; runtime: AgentRuntime },
  settings: Settings,
  previous: CubicleConfig,
): CubicleConfig {
  const config = configFor(settings, previous); // validates names first
  const change = planTeamChange(deps.store.agents(), deps.store.tasks(), settings.team); // throws if someone busy would leave
  for (const worker of change.removed) deps.orchestrator.forget(worker.id);
  deps.store.replaceWorkers(
    change.workers.map((w) => (change.added.includes(w) ? { ...w, status: deps.store.running ? "idle" : "off" } : w)),
  );
  deps.orchestrator.setBudgets(config.turnBudgetUsd, config.agentBudgetUsd);
  deps.runtime.configure?.({ model: config.model, workerAllowedTools: config.workerAllowedTools });
  deps.store.setOfficeName(config.officeName ?? null);
  return config;
}
