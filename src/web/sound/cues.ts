// Which sound effects a change in the team should make: only the ones that
// matter to you. Pure: it compares the state before and after, so it's
// unit-tested and the audio code only plays.
import type { TeamState } from "../../shared/types.js";

export type Cue =
  | "question" // an agent needs you
  | "message" // an agent said something to you
  | "pr" // a pull request is ready for you
  | "done" // a task finished
  | "error"; // an agent got stuck

/**
 * The sounds for what matters to you: someone needs you, a message or a pull
 * request is waiting for you, work is done, or someone is stuck. Routine
 * activity (typing, walking, agents talking to each other, new notes) is
 * silent: you can see it in the office.
 */
export function cuesBetween(prev: TeamState | null, next: TeamState): Cue[] {
  if (!prev) return [];
  const cues = new Set<Cue>();

  const agents = new Set(next.agents.map((a) => a.id));
  const seenMessages = new Set(prev.messages.map((m) => m.id));
  if (next.messages.some((m) => !seenMessages.has(m.id) && agents.has(m.from) && m.to === "human")) cues.add("message");

  const seenAsks = new Set(prev.actionItems.map((i) => i.id));
  if (next.actionItems.some((i) => !seenAsks.has(i.id) && i.answer === null)) cues.add("question");

  for (const task of next.tasks) {
    const before = prev.tasks.find((t) => t.id === task.id);
    if (!before || before.status === task.status) continue;
    if (task.status === "review") cues.add("pr");
    if (task.status === "done") cues.add("done");
  }

  for (const agent of next.agents) {
    const before = prev.agents.find((a) => a.id === agent.id);
    if (agent.status === "error" && before?.status !== "error") cues.add("error");
  }

  // The most important sound wins when several happen at once.
  const priority: Cue[] = ["question", "error", "pr", "done", "message"];
  return priority.filter((c) => cues.has(c)).slice(0, 2);
}
