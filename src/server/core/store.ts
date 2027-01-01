import type {
  ActionItem,
  Agent,
  Choice,
  LogEntry,
  Message,
  Party,
  Role,
  ServerEvent,
  Task,
  TaskSpec,
  TaskStatus,
  TeamState,
} from "../../shared/types.js";
import type { InboxItem } from "./prompts.js";
import { transition } from "./tasks.js";
import { CHECKERS, type CheckerRole } from "../../shared/checkers.js";

const MAX_LOG = 500;
const MAX_MESSAGES = 300;

// globalThis.crypto works in Node 22+ and every browser, so the core has no
// Node-only imports and the same engine runs the in-browser demo.
export const newId = (prefix: string) => `${prefix}_${globalThis.crypto.randomUUID().slice(0, 8)}`;

/** What's saved: the team's state, and each agent's unread mail. The mail isn't part of TeamState, so it never goes to the UI. */
export type SavedState = TeamState & { mail?: Record<string, InboxItem[]> };

/**
 * Where the store keeps its state between runs. The server saves to
 * .cubicle/state.json and .cubicle/events.jsonl (server/persistence.ts);
 * tests and demos pass null and keep everything in memory.
 */
export interface Persistence {
  /** The last saved state, or null if there is none. Throws if starting without it would lose it. */
  load(): Partial<SavedState> | null;
  /** Overwrites the saved state. */
  save(state: SavedState): void;
  /** Appends timestamped events, one JSON object per line. */
  append(lines: string[]): void;
}

/**
 * The single source of truth for the team. Every change goes through a method
 * here, which updates memory, tells every listener (the UI), and schedules a
 * save through the Persistence port.
 */
export class Store {
  private state: TeamState;
  private listeners = new Set<(event: ServerEvent) => void>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingEvents: string[] = [];

  constructor(
    initial: TeamState,
    private readonly persistence: Persistence | null,
    /** Mail each agent hasn't picked up yet, by agent id. */
    private readonly mailboxes = new Map<string, InboxItem[]>(),
  ) {
    this.state = initial;
  }

  /** Restores saved tasks, messages and agent sessions, if there are any. */
  static load(initial: TeamState, persistence: Persistence | null): Store {
    const saved = persistence?.load() ?? null;
    if (!saved) return new Store(initial, persistence);
    const agents = initial.agents.map((a) => {
      const old = saved.agents?.find((s) => s.id === a.id);
      return old
        ? {
            ...a,
            sessionId: old.sessionId,
            sessionTaskId: old.sessionTaskId,
            costUsd: old.costUsd,
            // Claude Code reports a resumed session's running total: without the last one, all of it would count again.
            ...(old.sessionCost ? { sessionCost: old.sessionCost } : {}),
            turns: old.turns,
            taskId: old.taskId,
            branch: old.branch,
            paused: old.paused ?? false,
            // The session is resumed, so its context figure still holds.
            ...(old.context ? { context: old.context } : {}),
            ...(old.rateLimitedUntil ? { rateLimitedUntil: old.rateLimitedUntil } : {}),
            ...(old.askOnly ? { askOnly: true } : {}),
            // Runtimes that report tokens (Codex): what they used, and that their cost is unknown.
            ...(old.costUnknown ? { costUnknown: true as const } : {}),
            ...(old.tokens ? { tokens: old.tokens } : {}),
            ...(old.sessionTokens ? { sessionTokens: old.sessionTokens } : {}),
          }
        : a;
    });
    return new Store(
      {
        ...initial,
        agents,
        // A backlog task with nothing left to wait for is ready to assign: tasks saved before specs, and
        // tasks whose blockers were marked done before 1.2 unblocked dependents (they stayed in backlog for good).
        // Not a ticket: it waits in backlog by design until its parts are folded in.
        tasks: (() => {
          const tasks = saved.tasks ?? [];
          const done = new Set(tasks.filter((t) => t.status === "done").map((t) => t.id));
          const known = new Set(tasks.map((t) => t.id));
          const waiting = (t: Task) => (t.dependsOn ?? []).some((id) => known.has(id) && !done.has(id));
          return tasks.map((t) => (t.status === "backlog" && !t.ticket && !waiting(t) ? { ...t, status: "spec_ready" as const } : t));
        })(),
        messages: saved.messages ?? [],
        actionItems: saved.actionItems ?? [],
        log: saved.log ?? [],
        handedIssues: saved.handedIssues ?? [],
      },
      persistence,
      new Map(Object.entries(saved.mail ?? {}).filter(([id]) => agents.some((a) => a.id === id))), // not for someone who has left
    );
  }

  snapshot(): TeamState {
    return structuredClone(this.state);
  }

  subscribe(listener: (event: ServerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: ServerEvent) {
    for (const listener of this.listeners) listener(event);
    if (this.persistence) this.pendingEvents.push(JSON.stringify({ at: Date.now(), ...event }));
    this.scheduleSave();
  }

  private scheduleSave() {
    if (!this.persistence || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 250);
  }

  saveNow() {
    if (!this.persistence) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.persistence.save({ ...this.state, running: false, mail: Object.fromEntries(this.mailboxes) });
    if (this.pendingEvents.length > 0) {
      this.persistence.append(this.pendingEvents);
      this.pendingEvents = [];
    }
  }

  // ---- team ----

  get running() {
    return this.state.running;
  }

  setRunning(running: boolean) {
    this.state.running = running;
    this.emit({ type: "team", running });
  }

  // ---- mail ----

  /** What's waiting for an agent's next turn, oldest first. */
  mail(agentId: string): readonly InboxItem[] {
    return this.mailboxes.get(agentId) ?? [];
  }

  /** Replaces an agent's waiting mail. Saved, so closing Cubicle doesn't lose a message nobody has read. */
  setMail(agentId: string, items: readonly InboxItem[]) {
    if (items.length > 0) this.mailboxes.set(agentId, [...items]);
    else this.mailboxes.delete(agentId);
    this.scheduleSave();
  }

  // ---- agents ----

  agents(): Agent[] {
    return this.state.agents;
  }

  agent(id: string): Agent | undefined {
    return this.state.agents.find((a) => a.id === id);
  }

  lead(): Agent {
    const lead = this.state.agents.find((a) => a.role === "lead");
    if (!lead) throw new Error("No lead agent");
    return lead;
  }

  workers(): Agent[] {
    return this.state.agents.filter((a) => a.role === "worker");
  }

  /** A checker (QA, an auditor, the reviewer), if one is hired for that role. */
  checker(role: CheckerRole): Agent | undefined {
    return this.state.agents.find((a) => a.role === role);
  }

  /** The QA tester, if one is hired. */
  qa(): Agent | undefined {
    return this.checker("qa");
  }

  /** The code reviewer, if one is hired. */
  reviewer(): Agent | undefined {
    return this.checker("reviewer");
  }

  /** Everyone hired to check builds, in the order they check. */
  checkers(): Agent[] {
    return CHECKERS.flatMap((c) => this.state.agents.filter((a) => a.role === c.role));
  }

  updateAgent(id: string, patch: Partial<Omit<Agent, "id" | "role" | "name">>): Agent {
    const agent = this.agent(id);
    if (!agent) throw new Error(`Unknown agent ${id}`);
    Object.assign(agent, patch);
    this.emit({ type: "agent", agent: { ...agent } });
    return agent;
  }

  // ---- tasks ----

  tasks(): Task[] {
    return this.state.tasks;
  }

  task(id: string): Task | undefined {
    return this.state.tasks.find((t) => t.id === id);
  }

  /** A new task: waiting in the backlog when it depends on unfinished tasks, otherwise ready to assign. */
  addTask(title: string, description: string, dependsOn: string[] = [], spec?: TaskSpec, waiting = false): Task {
    const now = Date.now();
    const task: Task = {
      id: newId("task"),
      title,
      description,
      status: waiting ? "backlog" : "spec_ready",
      assigneeId: null,
      branch: null,
      prUrl: null,
      note: null,
      ...(dependsOn.length > 0 ? { dependsOn } : {}),
      ...(spec ? { spec } : {}),
      createdAt: now,
      updatedAt: now,
    };
    this.state.tasks.push(task);
    this.emit({ type: "task", task: { ...task } });
    return task;
  }

  updateTask(id: string, patch: Partial<Omit<Task, "id" | "createdAt">>): Task {
    const task = this.task(id);
    if (!task) throw new Error(`Unknown task ${id}`);
    const now = Date.now();
    if (patch.status && patch.status !== task.status) {
      transition(task, patch.status); // throws on an illegal move
      // How long tasks take: from first being worked on to done.
      // A worker can open the PR without saying "in progress" first: the clock starts on whichever comes first.
      if (["in_progress", "checks", "review"].includes(patch.status) && task.startedAt === undefined) task.startedAt = now;
      if (patch.status === "done") task.doneAt = now;
    }
    Object.assign(task, patch, { updatedAt: now });
    this.emit({ type: "task", task: { ...task } });
    return task;
  }

  /** Takes a task off the board. Only for one nobody has started: the lead dropped it (ToolHost.dropTask checks). */
  removeTask(id: string): Task {
    const task = this.task(id);
    if (!task) throw new Error(`Unknown task ${id}`);
    this.state.tasks = this.state.tasks.filter((t) => t.id !== id);
    this.emit({ type: "task_removed", taskId: id });
    return task;
  }

  /**
   * A turn's cost, counted toward the task its agent held, and split by the
   * agent's role. Null is a turn with no price (Codex): it counts as a turn,
   * and marks the task's cost unknown rather than adding $0.
   */
  addTaskCost(id: string, role: Role, costUsd: number | null) {
    const task = this.task(id);
    if (!task) return;
    const round = (usd: number) => Math.round(usd * 10_000) / 10_000;
    task.turns = (task.turns ?? 0) + 1;
    task.costUsd = round((task.costUsd ?? 0) + (costUsd ?? 0));
    if (costUsd === null) task.costUnknown = true;
    else task.costByRole = { ...task.costByRole, [role]: round((task.costByRole?.[role] ?? 0) + costUsd) };
    this.emit({ type: "task", task: { ...task } });
  }

  tasksWithStatus(...statuses: TaskStatus[]): Task[] {
    return this.state.tasks.filter((t) => statuses.includes(t.status));
  }

  /** Tasks the lead can hand out now: spec checked, nothing to wait for, and in a plan the human started. */
  assignable(): Task[] {
    return this.state.tasks.filter((t) => t.status === "spec_ready" && !t.awaitingApproval);
  }

  /** Replaces the workers (Settings changed the team). The lead stays. */
  replaceWorkers(workers: Agent[], checkers: Agent[] = this.checkers()) {
    this.state.agents = [this.lead(), ...workers.map((w) => ({ ...w })), ...checkers.map((c) => ({ ...c }))];
    this.emit({ type: "snapshot", state: this.snapshot() });
  }

  setStack(stack: TeamState["stack"]) {
    this.state.stack = stack ?? null;
    this.emit({ type: "snapshot", state: this.snapshot() });
  }

  stack(): TeamState["stack"] {
    return this.state.stack ?? null;
  }

  /** Says, once, who kept working while Cubicle was closed (the office shows a banner). */
  setResumed(names: string[]) {
    this.state.resumed = names.length > 0 ? { names, at: Date.now() } : null;
    this.emit({ type: "snapshot", state: this.snapshot() });
  }

  /** Issues the human handed over that no task has linked yet (kept across restarts). */
  handedIssues(): number[] {
    return [...(this.state.handedIssues ?? [])];
  }

  handIssue(number: number) {
    this.state.handedIssues = [...new Set([...(this.state.handedIssues ?? []), number])];
    this.emit({ type: "snapshot", state: this.snapshot() });
  }

  /** A task linked it: it's no longer waiting. */
  issueLinked(number: number) {
    this.state.handedIssues = (this.state.handedIssues ?? []).filter((n) => n !== number);
    this.emit({ type: "snapshot", state: this.snapshot() });
  }

  setOfficeName(name: string | null) {
    this.state.officeName = name;
    this.emit({ type: "snapshot", state: this.snapshot() });
  }

  // ---- messages ----

  addMessage(from: Party, to: Party, text: string): Message {
    const message: Message = { id: newId("msg"), from, to, text, at: Date.now() };
    this.state.messages.push(message);
    if (this.state.messages.length > MAX_MESSAGES) this.state.messages.splice(0, this.state.messages.length - MAX_MESSAGES);
    this.emit({ type: "message", message });
    return message;
  }

  message(id: string): Message | undefined {
    return this.state.messages.find((m) => m.id === id);
  }

  updateMessage(id: string, patch: Pick<Message, "delivery">): Message {
    const message = this.message(id);
    if (!message) throw new Error(`Unknown message ${id}`);
    Object.assign(message, patch);
    this.emit({ type: "message", message: { ...message } });
    return message;
  }

  // ---- action items ----

  /** `about` marks what answering does beyond telling the agent: start a plan, or allow a website. */
  addActionItem(agentId: string, question: string, options?: Choice[], about: Pick<ActionItem, "plan" | "website" | "escalation" | "blockedPorts"> = {}): ActionItem {
    const item: ActionItem = {
      id: newId("ask"),
      agentId,
      question,
      ...(options ? { options: options.map((o) => ({ ...o })) } : {}),
      ...(about.plan ? { plan: { taskIds: [...about.plan.taskIds] } } : {}),
      ...(about.website ? { website: { ...about.website } } : {}),
      ...(about.escalation ? { escalation: { ...about.escalation } } : {}),
      ...(about.blockedPorts ? { blockedPorts: { ...about.blockedPorts } } : {}),
      answer: null,
      at: Date.now(),
    };
    this.state.actionItems.push(item);
    this.emit({ type: "action", item: { ...item } });
    return item;
  }

  /** Another agent needs the website an open question is about: it hears the answer too. */
  addWebsiteAsker(id: string, agentId: string): ActionItem {
    const item = this.state.actionItems.find((i) => i.id === id);
    if (!item?.website) throw new Error(`Action item ${id} isn't about a website`);
    if (item.agentId === agentId || item.website.alsoAsked?.includes(agentId)) return item;
    item.website = { ...item.website, alsoAsked: [...(item.website.alsoAsked ?? []), agentId] };
    this.emit({ type: "action", item: { ...item } });
    return item;
  }

  answerActionItem(id: string, answer: string): ActionItem {
    const item = this.state.actionItems.find((i) => i.id === id);
    if (!item) throw new Error(`Unknown action item ${id}`);
    if (item.answer !== null) throw new Error("Already answered");
    item.answer = answer;
    this.emit({ type: "action", item: { ...item } });
    return item;
  }

  dismissActionItem(id: string): ActionItem {
    const item = this.state.actionItems.find((i) => i.id === id);
    if (!item) throw new Error(`Unknown action item ${id}`);
    if (item.answer !== null) throw new Error("Already answered");
    item.answer = "";
    item.dismissed = true;
    this.emit({ type: "action", item: { ...item } });
    return item;
  }

  // ---- log ----

  log(agentId: string, kind: LogEntry["kind"], text: string): LogEntry {
    const entry: LogEntry = { id: newId("log"), agentId, kind, text, at: Date.now() };
    this.state.log.push(entry);
    if (this.state.log.length > MAX_LOG) this.state.log.splice(0, this.state.log.length - MAX_LOG);
    this.emit({ type: "log", entry });
    return entry;
  }
}
