// Which sound effects a change in the team should make. Pure: it compares the
// state before and after, so it's unit-tested and the audio code only plays.
import type { TeamState } from "../../shared/types.js";

export type Cue =
  | "start" // the team started
  | "note" // a task was written up
  | "message" // an agent said something to you
  | "chat" // agents talking to each other
  | "scheme" // the lead hands a worker a mission
  | "question" // an agent needs you
  | "pr" // a pull request opened
  | "review" // review feedback came back
  | "done" // a task finished
  | "error"; // an agent got stuck

export function cuesBetween(prev: TeamState | null, next: TeamState): Cue[] {
  if (!prev) return [];
  const cues = new Set<Cue>();

  if (!prev.running && next.running) cues.add("start");

  const agents = new Set(next.agents.map((a) => a.id));
  const lead = next.agents.find((a) => a.role === "lead")?.id;
  const seenMessages = new Set(prev.messages.map((m) => m.id));
  for (const m of next.messages) {
    if (seenMessages.has(m.id) || !agents.has(m.from)) continue;
    cues.add(m.to === "human" ? "message" : m.from === lead ? "scheme" : "chat");
  }

  const seenAsks = new Set(prev.actionItems.map((i) => i.id));
  if (next.actionItems.some((i) => !seenAsks.has(i.id) && i.answer === null)) cues.add("question");

  for (const task of next.tasks) {
    const before = prev.tasks.find((t) => t.id === task.id);
    if (!before) cues.add("note");
    else if (before.status !== task.status) {
      if (task.status === "review") cues.add("pr");
      if (task.status === "in_progress" && before.status === "review") cues.add("review");
      if (task.status === "done") cues.add("done");
    }
  }

  for (const agent of next.agents) {
    const before = prev.agents.find((a) => a.id === agent.id);
    if (agent.status === "error" && before?.status !== "error") cues.add("error");
  }

  // The most important sound wins when several happen at once.
  const priority: Cue[] = ["question", "review", "done", "pr", "error", "message", "scheme", "start", "note", "chat"];
  return priority.filter((c) => cues.has(c)).slice(0, 2);
}

/** True when anyone is typing (working at their desk): drives the keyboard clicks. */
export function anyoneTyping(state: TeamState): boolean {
  return state.running && state.agents.some((a) => a.status === "working");
}
