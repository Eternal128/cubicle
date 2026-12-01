// Changing the team while Cubicle runs: who's added, who leaves, who
// changes specialty or model. Pure, so the rules are unit-tested; the store
// and orchestrator apply the result.
import { configSchema, type CubicleConfig, type McpServer, SECRET_MASK, type Settings } from "../../shared/schemas.js";
import type { Agent, Task } from "../../shared/types.js";
import type { AgentRuntime } from "../runtime/types.js";
import type { Orchestrator } from "./orchestrator.js";
import type { Store } from "./store.js";
import { makeQa, makeReviewer, makeWorker } from "./team.js";
import { QA_NAME, REVIEWER_NAME } from "../../shared/names.js";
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

/**
 * Hiring, renaming or letting go of a checker (the QA tester or the
 * reviewer). Kept: its session, spend and task. Refused while it's in the
 * middle of checking something.
 */
function planCheckerChange(
  current: Agent | undefined,
  tasks: Task[],
  wantedConfig: { enabled: boolean; name: string; model?: string } | undefined,
  make: (wanted: { name: string; model?: string }) => Agent,
  busy: (name: string, title: string) => string,
): { agent: Agent | null; added: boolean; removed: Agent | null } {
  const wanted = wantedConfig?.enabled ? wantedConfig : null;
  if (current && (!wanted || wanted.name.toLowerCase() !== current.id)) {
    const task = current.taskId ? tasks.find((t) => t.id === current.taskId) : undefined;
    if (task && task.status === "checks") throw new Error(busy(current.name, task.title));
  }
  if (!wanted) return { agent: null, added: false, removed: current ?? null };
  if (current && wanted.name.toLowerCase() === current.id) return { agent: { ...current, model: wanted.model ?? null }, added: false, removed: null };
  return { agent: make(wanted), added: true, removed: current ?? null };
}

export function planQaChange(current: Agent | undefined, tasks: Task[], qa: CubicleConfig["qa"]) {
  return planCheckerChange(current, tasks, qa, makeQa, (name, title) => `${name} is testing "${title}". Let them finish before changing QA.`);
}

export function planReviewerChange(current: Agent | undefined, tasks: Task[], reviewer: CubicleConfig["reviewer"]) {
  return planCheckerChange(
    current,
    tasks,
    reviewer,
    makeReviewer,
    (name, title) => `${name} is reviewing "${title}". Let them finish before changing the reviewer.`,
  );
}

/** A checker's Settings row: the hired agent, else the saved name. */
function checkerSetting(agent: Agent | undefined, saved: string): { enabled: boolean; name: string; model?: string } {
  return agent ? { enabled: true, name: agent.name, ...(agent.model ? { model: agent.model } : {}) } : { enabled: false, name: saved };
}

/** The Settings form's starting values, from the live team and the config. */
export function currentSettings(
  agents: Agent[],
  config: Pick<CubicleConfig, "model" | "turnBudgetUsd" | "agentBudgetUsd" | "workerAllowedTools" | "officeName"> &
    Partial<Pick<CubicleConfig, "mcpServers" | "env" | "keepAgentsRunning" | "qa" | "reviewer" | "testCommand">>,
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
    // Secrets never go to the browser: values are masked, and a masked value saved back means "unchanged".
    mcpServers: Object.fromEntries(Object.entries(config.mcpServers ?? {}).map(([name, s]) => [name, maskServer(s)])),
    env: mask(config.env ?? {}),
    keepAgentsRunning: config.keepAgentsRunning ?? true,
    qa: checkerSetting(agents.find((a) => a.role === "qa"), config.qa?.name ?? QA_NAME),
    reviewer: checkerSetting(agents.find((a) => a.role === "reviewer"), config.reviewer?.name ?? REVIEWER_NAME),
    ...(config.testCommand ? { testCommand: config.testCommand } : {}),
  };
}

const mask = (values: Record<string, string>) => Object.fromEntries(Object.keys(values).map((k) => [k, SECRET_MASK]));
const maskServer = (s: McpServer): McpServer => ("command" in s ? { ...s, env: mask(s.env) } : { ...s, headers: mask(s.headers) });

/** Puts back the real values behind any masked ones the form sent unchanged. */
export function unmask(settings: Settings, previous: Pick<CubicleConfig, "mcpServers" | "env">): Settings {
  const keep = (values: Record<string, string>, old: Record<string, string> | undefined) =>
    Object.fromEntries(Object.entries(values).flatMap(([k, v]) => (v === SECRET_MASK ? (old?.[k] !== undefined ? [[k, old[k]]] : []) : [[k, v]])));
  const servers = Object.fromEntries(
    Object.entries(settings.mcpServers ?? {}).map(([name, s]) => {
      const old = previous.mcpServers[name];
      if ("command" in s) return [name, { ...s, env: keep(s.env, old && "command" in old ? old.env : undefined) }];
      return [name, { ...s, headers: keep(s.headers, old && "url" in old ? old.headers : undefined) }];
    }),
  );
  return { ...settings, mcpServers: servers, env: keep(settings.env ?? {}, previous.env) };
}

/** The config file's contents for these settings, keeping anything Settings doesn't edit. */
export function configFor(form: Settings, previous: CubicleConfig): CubicleConfig {
  const settings = unmask(form, previous);
  const result = configSchema.safeParse({
    ...(previous.baseBranch ? { baseBranch: previous.baseBranch } : {}),
    workers: settings.team.length,
    team: settings.team.map((m) => ({ name: m.name, skill: m.skill, ...(m.model?.trim() ? { model: m.model.trim() } : {}) })),
    ...(settings.model?.trim() ? { model: settings.model.trim() } : {}),
    turnBudgetUsd: settings.turnBudgetUsd,
    agentBudgetUsd: settings.agentBudgetUsd,
    workerAllowedTools: settings.workerAllowedTools,
    ...(settings.officeName?.trim() ? { officeName: settings.officeName.trim() } : {}),
    mcpServers: settings.mcpServers,
    env: settings.env,
    keepAgentsRunning: settings.keepAgentsRunning ?? true,
    ...(settings.qa ? { qa: checkerConfig(settings.qa) } : {}),
    ...(settings.reviewer ? { reviewer: checkerConfig(settings.reviewer) } : {}),
    ...(settings.testCommand?.trim() ? { testCommand: settings.testCommand.trim() } : {}),
  });
  if (!result.success) throw new Error(result.error.issues.map((i) => i.message).join(" "));
  return result.data;
}

function checkerConfig(c: { enabled: boolean; name: string; model?: string }) {
  return { enabled: c.enabled, name: c.name, ...(c.model?.trim() ? { model: c.model.trim() } : {}) };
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
  const qa = planQaChange(deps.store.qa(), deps.store.tasks(), config.qa);
  const reviewer = planReviewerChange(deps.store.reviewer(), deps.store.tasks(), config.reviewer);
  for (const worker of change.removed) deps.orchestrator.forget(worker.id);
  if (qa.removed) deps.orchestrator.forget(qa.removed.id);
  if (reviewer.removed) deps.orchestrator.forget(reviewer.removed.id);
  const fresh = (a: Agent) => ({ ...a, status: deps.store.running ? ("idle" as const) : ("off" as const) });
  deps.store.replaceWorkers(
    change.workers.map((w) => (change.added.includes(w) ? fresh(w) : w)),
    qa.agent && qa.added ? fresh(qa.agent) : qa.agent,
    reviewer.agent && reviewer.added ? fresh(reviewer.agent) : reviewer.agent,
  );
  deps.orchestrator.setBudgets(config.turnBudgetUsd, config.agentBudgetUsd);
  deps.runtime.configure?.({ model: config.model, workerAllowedTools: config.workerAllowedTools, mcpServers: config.mcpServers, env: config.env });
  deps.store.setOfficeName(config.officeName ?? null);
  return config;
}
