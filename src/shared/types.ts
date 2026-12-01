// The shapes the server and the web UI share. The server owns the state; the
// UI receives a full snapshot on connect and then one event per change.

import type { Skill } from "./skills.js";

export type Role = "lead" | "worker";

/** What an agent is doing right now. Drives the desk light in the office. */
export type AgentStatus =
  | "off" // team not started
  | "idle" // waiting for work
  | "thinking" // model is generating
  | "working" // running a tool (editing, testing, ...)
  | "waiting" // asked the human something, waiting for the answer
  | "error"; // last turn failed

export interface Agent {
  id: string;
  name: string;
  role: Role;
  /** What this worker is best at (null for the lead). */
  skill: Skill | null;
  /** Claude model for this agent, when it differs from the team's. */
  model: string | null;
  status: AgentStatus;
  /** One short line for the speech bubble: "Editing src/app.ts". */
  activity: string | null;
  /** The task this agent is on (workers only). */
  taskId: string | null;
  /** Git branch of the agent's worktree (workers only). */
  branch: string | null;
  /** Claude Code session, resumed on every turn so the agent remembers. */
  sessionId: string | null;
  /** Total model spend for this agent, in US dollars. */
  costUsd: number;
  turns: number;
}

export type TaskStatus = "backlog" | "assigned" | "in_progress" | "review" | "done";

export interface Task {
  id: string;
  /** Short and human: "Add a dark mode toggle". */
  title: string;
  /** What to build and how to know it's done. */
  description: string;
  status: TaskStatus;
  assigneeId: string | null;
  branch: string | null;
  prUrl: string | null;
  /** Last note from the worker: "Tests pass, opening PR". */
  note: string | null;
  /** Review feedback already handled (ids), so each comment goes back to the worker once. */
  reviewSeen?: string[];
  createdAt: number;
  updatedAt: number;
}

/** Who a message is from or to: an agent id, or the human. */
export type Party = string | "human";

export interface Message {
  id: string;
  from: Party;
  to: Party;
  text: string;
  at: number;
}

/** Something an agent needs from the human before it can go on. */
export interface ActionItem {
  id: string;
  agentId: string;
  question: string;
  answer: string | null;
  at: number;
}

/** One line in an agent's activity log. */
export interface LogEntry {
  id: string;
  agentId: string;
  kind: "text" | "tool" | "result" | "error" | "system";
  text: string;
  at: number;
}

export interface TeamState {
  repoName: string;
  running: boolean;
  demo: boolean;
  agents: Agent[];
  tasks: Task[];
  messages: Message[];
  actionItems: ActionItem[];
  log: LogEntry[];
}

/** Server → UI live updates (Server-Sent Events). */
export type ServerEvent =
  | { type: "snapshot"; state: TeamState }
  | { type: "agent"; agent: Agent }
  | { type: "task"; task: Task }
  | { type: "message"; message: Message }
  | { type: "action"; item: ActionItem }
  | { type: "log"; entry: LogEntry }
  | { type: "team"; running: boolean };

export const TASK_COLUMNS: { status: TaskStatus; label: string }[] = [
  { status: "backlog", label: "Backlog" },
  { status: "assigned", label: "Assigned" },
  { status: "in_progress", label: "In progress" },
  { status: "review", label: "In review" },
  { status: "done", label: "Done" },
];
