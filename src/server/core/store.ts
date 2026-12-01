import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type {
  ActionItem,
  Agent,
  LogEntry,
  Message,
  Party,
  ServerEvent,
  Task,
  TaskStatus,
  TeamState,
} from "../../shared/types.js";
import { transition } from "./tasks.js";

const MAX_LOG = 500;
const MAX_MESSAGES = 300;

export const newId = (prefix: string) => `${prefix}_${randomUUID().slice(0, 8)}`;

export interface StoreFiles {
  /** Latest full state, rewritten on change: .cubicle/state.json */
  state: string;
  /** Every event, appended: .cubicle/events.jsonl (powers session replay) */
  events: string;
}

/**
 * The single source of truth for the team. Every change goes through a method
 * here, which updates memory, tells every listener (the web UI via SSE), and
 * schedules a save: the full state to state.json, and each event, with a
 * timestamp, to events.jsonl.
 *
 * Note: this module does file I/O for persistence only; pass `files: null`
 * (tests, demo) to keep everything in memory.
 */
export class Store {
  private state: TeamState;
  private listeners = new Set<(event: ServerEvent) => void>();
  private saveTimer: NodeJS.Timeout | null = null;
  private pendingEvents: string[] = [];

  constructor(
    initial: TeamState,
    private readonly files: StoreFiles | null,
  ) {
    this.state = initial;
  }

  /** Loads saved tasks, messages and agent sessions, if a state file exists. */
  static load(initial: TeamState, files: StoreFiles | null): Store {
    if (files) {
      try {
        const saved = JSON.parse(readFileSync(files.state, "utf8")) as Partial<TeamState>;
        const agents = initial.agents.map((a) => {
          const old = saved.agents?.find((s) => s.id === a.id);
          return old
            ? { ...a, sessionId: old.sessionId, costUsd: old.costUsd, turns: old.turns, taskId: old.taskId, branch: old.branch }
            : a;
        });
        return new Store(
          {
            ...initial,
            agents,
            tasks: saved.tasks ?? [],
            messages: saved.messages ?? [],
            actionItems: saved.actionItems ?? [],
            log: saved.log ?? [],
          },
          files,
        );
      } catch {
        // No state yet, or unreadable: start fresh.
      }
    }
    return new Store(initial, files);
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
    if (this.files) this.pendingEvents.push(JSON.stringify({ at: Date.now(), ...event }));
    this.scheduleSave();
  }

  private scheduleSave() {
    if (!this.files || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 250);
  }

  saveNow() {
    if (!this.files) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    mkdirSync(dirname(this.files.state), { recursive: true });
    const tmp = `${this.files.state}.tmp`;
    writeFileSync(tmp, JSON.stringify({ ...this.state, running: false }, null, 2));
    renameSync(tmp, this.files.state);
    if (this.pendingEvents.length > 0) {
      appendFileSync(this.files.events, `${this.pendingEvents.join("\n")}\n`);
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

  addTask(title: string, description: string): Task {
    const now = Date.now();
    const task: Task = {
      id: newId("task"),
      title,
      description,
      status: "backlog",
      assigneeId: null,
      branch: null,
      prUrl: null,
      note: null,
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
    if (patch.status && patch.status !== task.status) transition(task, patch.status); // throws on an illegal move
    Object.assign(task, patch, { updatedAt: Date.now() });
    this.emit({ type: "task", task: { ...task } });
    return task;
  }

  tasksWithStatus(...statuses: TaskStatus[]): Task[] {
    return this.state.tasks.filter((t) => statuses.includes(t.status));
  }

  // ---- messages ----

  addMessage(from: Party, to: Party, text: string): Message {
    const message: Message = { id: newId("msg"), from, to, text, at: Date.now() };
    this.state.messages.push(message);
    if (this.state.messages.length > MAX_MESSAGES) this.state.messages.splice(0, this.state.messages.length - MAX_MESSAGES);
    this.emit({ type: "message", message });
    return message;
  }

  // ---- action items ----

  addActionItem(agentId: string, question: string): ActionItem {
    const item: ActionItem = { id: newId("ask"), agentId, question, answer: null, at: Date.now() };
    this.state.actionItems.push(item);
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

  // ---- log ----

  log(agentId: string, kind: LogEntry["kind"], text: string): LogEntry {
    const entry: LogEntry = { id: newId("log"), agentId, kind, text, at: Date.now() };
    this.state.log.push(entry);
    if (this.state.log.length > MAX_LOG) this.state.log.splice(0, this.state.log.length - MAX_LOG);
    this.emit({ type: "log", entry });
    return entry;
  }
}
