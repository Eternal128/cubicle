// Changing the team while Cubicle runs: who's added, who leaves, who
// changes specialty or model. Pure, so the rules are unit-tested; the store
// and orchestrator apply the result.
import { configSchema, type CubicleConfig, DEFAULT_SANDBOX, type McpServer, SECRET_MASK, type Settings, settingsBody } from "../../shared/schemas.js";
import type { Agent, Task } from "../../shared/types.js";
import type { AgentRuntime } from "../runtime/types.js";
import type { Orchestrator } from "./orchestrator.js";
import type { Store } from "./store.js";
import type { ToolHost } from "./tool-host.js";
import { makeChecker, makeWorker } from "./team.js";
import { CHECKERS, checker, type CheckerRole, noun } from "../../shared/checkers.js";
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
 * Hiring, renaming or letting go of a checker (QA, an auditor, the
 * reviewer). Kept: its session, spend and task. Refused while it's in the
 * middle of checking something.
 */
export function planCheckerChange(
  role: CheckerRole,
  current: Agent | undefined,
  tasks: Task[],
  wantedConfig: { enabled: boolean; name: string; model?: string } | undefined,
): { agent: Agent | null; added: boolean; removed: Agent | null } {
  const wanted = wantedConfig?.enabled ? wantedConfig : null;
  if (current && (!wanted || wanted.name.toLowerCase() !== current.id)) {
    const task = current.taskId ? tasks.find((t) => t.id === current.taskId) : undefined;
    if (task && task.status === "checks") {
      const doing = role === "qa" ? "testing" : role === "reviewer" ? "reviewing" : "auditing";
      throw new Error(`${current.name} is ${doing} "${task.title}". Let them finish before changing the ${noun(checker(role))}.`);
    }
  }
  if (!wanted) return { agent: null, added: false, removed: current ?? null };
  if (current && wanted.name.toLowerCase() === current.id) return { agent: { ...current, model: wanted.model ?? null }, added: false, removed: null };
  return { agent: makeChecker(role, wanted), added: true, removed: current ?? null };
}

/** A checker's Settings row: the hired agent, else the saved name. */
function checkerSetting(agent: Agent | undefined, saved: string): { enabled: boolean; name: string; model?: string } {
  return agent ? { enabled: true, name: agent.name, ...(agent.model ? { model: agent.model } : {}) } : { enabled: false, name: saved };
}

/** The Settings form's starting values, from the live team and the config. */
export function currentSettings(
  agents: Agent[],
  config: Pick<CubicleConfig, "model" | "turnBudgetUsd" | "agentBudgetUsd" | "workerAllowedTools" | "officeName"> &
    Partial<Pick<CubicleConfig, "leadModel" | "costProfile">> &
    Partial<Pick<CubicleConfig, "mcpServers" | "env" | "keepAgentsRunning" | "approvePlans" | "sandbox" | CheckerRole | "testCommand">>,
): Settings {
  return {
    team: agents
      .filter((a) => a.role === "worker")
      .map((a) => ({ name: a.name, skill: a.skill ?? "frontend", ...(a.model ? { model: a.model } : {}) })),
    ...(config.model ? { model: config.model } : {}),
    ...(config.leadModel ? { leadModel: config.leadModel } : {}),
    costProfile: config.costProfile ?? "economy",
    turnBudgetUsd: config.turnBudgetUsd,
    agentBudgetUsd: config.agentBudgetUsd,
    workerAllowedTools: [...config.workerAllowedTools],
    ...(config.officeName ? { officeName: config.officeName } : {}),
    // Secrets never go to the browser: values are masked, and a masked value saved back means "unchanged".
    mcpServers: Object.fromEntries(Object.entries(config.mcpServers ?? {}).map(([name, s]) => [name, maskServer(s)])),
    env: mask(config.env ?? {}),
    keepAgentsRunning: config.keepAgentsRunning ?? true,
    approvePlans: config.approvePlans ?? true,
    sandbox: { ...(config.sandbox ?? DEFAULT_SANDBOX), allowedDomains: [...(config.sandbox ?? DEFAULT_SANDBOX).allowedDomains] },
    ...(Object.fromEntries(
      CHECKERS.map((c) => [c.role, checkerSetting(agents.find((a) => a.role === c.role), config[c.role]?.name ?? c.name)]),
    ) as Pick<Settings, CheckerRole>),
    ...(config.testCommand ? { testCommand: config.testCommand } : {}),
  };
}

const mask = (values: Record<string, string>) => Object.fromEntries(Object.keys(values).map((k) => [k, SECRET_MASK]));
const maskServer = (s: McpServer): McpServer => ("command" in s ? { ...s, env: mask(s.env) } : { ...s, headers: mask(s.headers) });

/** A variable is both given a value and asked to be cleared. The message names it, never its value. */
export class EnvConflictError extends Error {}

/** Throws EnvConflictError when a name is sent with a real value and is also in `clearEnv`. */
export function checkEnvConflict(settings: Pick<Settings, "env" | "clearEnv">): void {
  const sent = settings.env ?? {};
  // Own keys only: a variable may be called "constructor", which every object has.
  const clash = (settings.clearEnv ?? []).find((name) => Object.hasOwn(sent, name) && sent[name] !== SECRET_MASK);
  if (clash) throw new EnvConflictError(`${clash} is set to a value and also listed to be cleared. Send one or the other.`);
}

/**
 * The env to save: the saved one, minus the names in `clearEnv`, with each
 * sent entry applied. A masked entry keeps its saved value (or is dropped
 * when nothing is saved under that name). A name left out is kept.
 */
function mergeEnv(sent: Record<string, string> | undefined, clear: string[] | undefined, saved: Record<string, string> | undefined): Record<string, string> {
  const merged = { ...saved };
  for (const name of clear ?? []) delete merged[name];
  for (const [name, value] of Object.entries(sent ?? {})) if (value !== SECRET_MASK) merged[name] = value;
  return merged;
}

/** Puts back the real values behind any masked ones the form sent unchanged. */
export function unmask(settings: Settings, previous: Pick<CubicleConfig, "mcpServers" | "env">): Settings {
  checkEnvConflict(settings);
  const keep = (values: Record<string, string>, old: Record<string, string> | undefined) =>
    Object.fromEntries(Object.entries(values).flatMap(([k, v]) => (v === SECRET_MASK ? (old?.[k] !== undefined ? [[k, old[k]]] : []) : [[k, v]])));
  const servers = Object.fromEntries(
    Object.entries(settings.mcpServers ?? {}).map(([name, s]) => {
      const old = previous.mcpServers[name];
      if ("command" in s) return [name, { ...s, env: keep(s.env, old && "command" in old ? old.env : undefined) }];
      return [name, { ...s, headers: keep(s.headers, old && "url" in old ? old.headers : undefined) }];
    }),
  );
  const { clearEnv: _cleared, ...rest } = settings;
  return { ...rest, mcpServers: servers, env: mergeEnv(settings.env, settings.clearEnv, previous.env) };
}

/** What the Settings window decides. Every other config field is kept as it is, new ones included. */
const EDITED = new Set(["workers", ...Object.keys(settingsBody.shape)]);

/** The config file's contents for these settings, keeping anything Settings doesn't edit. */
export function configFor(form: Settings, previous: CubicleConfig): CubicleConfig {
  const settings = unmask(form, previous);
  const result = configSchema.safeParse({
    ...Object.fromEntries(Object.entries(previous).filter(([key]) => !EDITED.has(key))),
    workers: settings.team.length,
    team: settings.team.map((m) => ({ name: m.name, skill: m.skill, ...(m.model?.trim() ? { model: m.model.trim() } : {}) })),
    ...(settings.model?.trim() ? { model: settings.model.trim() } : {}),
    ...(settings.leadModel?.trim() ? { leadModel: settings.leadModel.trim() } : {}),
    costProfile: settings.costProfile ?? "economy",
    turnBudgetUsd: settings.turnBudgetUsd,
    agentBudgetUsd: settings.agentBudgetUsd,
    workerAllowedTools: settings.workerAllowedTools,
    ...(settings.officeName?.trim() ? { officeName: settings.officeName.trim() } : {}),
    mcpServers: settings.mcpServers,
    env: settings.env,
    keepAgentsRunning: settings.keepAgentsRunning ?? true,
    approvePlans: settings.approvePlans ?? true,
    sandbox: settings.sandbox ?? DEFAULT_SANDBOX,
    ...Object.fromEntries(CHECKERS.flatMap((c) => (settings[c.role] ? [[c.role, checkerConfig(settings[c.role])]] : []))),
    ...(settings.testCommand?.trim() ? { testCommand: settings.testCommand.trim() } : {}),
  });
  if (!result.success) throw new Error(result.error.issues.map((i) => i.message).join(" "));
  return result.data;
}

/**
 * What to write to the config file after a change made in the app. The file
 * may have been edited by hand since Cubicle read it, so only what the change
 * touched (`before` to `after`) is applied to what the file says now.
 */
export function mergeIntoFile(before: CubicleConfig, after: CubicleConfig, file: CubicleConfig): CubicleConfig {
  const result = configSchema.safeParse(mergeEdit(before, after, file));
  if (!result.success) throw new Error(`.cubicle/config.json was changed by hand and doesn't fit these settings: ${result.error.issues.map((i) => i.message).join(" ")}`);
  return result.data;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function mergeEdit(before: unknown, after: unknown, file: unknown): unknown {
  if (same(before, after)) return file;
  if (isPlainObject(before) && isPlainObject(after) && isPlainObject(file)) {
    // Own keys only: a variable or server may be called "constructor", which every object has.
    const own = (from: Record<string, unknown>, key: string) => (Object.hasOwn(from, key) ? from[key] : undefined);
    const keys = new Set([...Object.keys(file), ...Object.keys(after)]);
    return Object.fromEntries([...keys].map((key) => [key, mergeEdit(own(before, key), own(after, key), own(file, key))]).filter(([, value]) => value !== undefined));
  }
  if (isTextList(before) && isTextList(after) && isTextList(file)) {
    return [...new Set([...file.filter((x) => after.includes(x) || !before.includes(x)), ...after.filter((x) => !before.includes(x))])];
  }
  return after;
}

function checkerConfig(c: { enabled: boolean; name: string; model?: string }) {
  return { enabled: c.enabled, name: c.name, ...(c.model?.trim() ? { model: c.model.trim() } : {}) };
}

/**
 * Applies new settings to the running team, all or nothing: the team
 * changes, budgets, model and office name take effect at once (agents
 * already mid-turn finish that turn the old way). Turning plan approval off
 * starts a plan that was waiting for it. Returns the new config so the caller
 * can save it.
 */
export function applySettings(
  deps: { store: Store; orchestrator: Orchestrator; runtime: AgentRuntime; tools: Pick<ToolHost, "startWaitingPlan"> },
  settings: Settings,
  previous: CubicleConfig,
): CubicleConfig {
  const config = configFor(settings, previous); // validates names first
  const change = planTeamChange(deps.store.agents(), deps.store.tasks(), settings.team); // throws if someone busy would leave
  // Every checker's change is planned before anything is applied, so one refusal changes nothing.
  const checkers = CHECKERS.map((c) => planCheckerChange(c.role, deps.store.checker(c.role), deps.store.tasks(), config[c.role]));
  for (const worker of change.removed) deps.orchestrator.forget(worker.id);
  for (const c of checkers) if (c.removed) deps.orchestrator.forget(c.removed.id);
  const fresh = (a: Agent) => ({ ...a, status: deps.store.running ? ("idle" as const) : ("off" as const) });
  deps.store.replaceWorkers(
    change.workers.map((w) => (change.added.includes(w) ? fresh(w) : w)),
    checkers.flatMap((c) => (c.agent ? [c.added ? fresh(c.agent) : c.agent] : [])),
  );
  deps.orchestrator.setBudgets(config.turnBudgetUsd, config.agentBudgetUsd);
  deps.store.updateAgent(deps.store.lead().id, { model: config.leadModel ?? null });
  deps.runtime.configure?.({ model: config.model, workerAllowedTools: config.workerAllowedTools, mcpServers: config.mcpServers, env: config.env, sandbox: config.sandbox });
  deps.store.setOfficeName(config.officeName ?? null);
  // Nobody would be asked about a waiting plan any more, and its tasks can't be assigned until it starts.
  if (!config.approvePlans) deps.tools.startWaitingPlan();
  return config;
}
