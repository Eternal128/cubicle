// Owns spotting stalled agents: one that holds a task it should be working on (or checking)
// and makes no tool call for N minutes gets one nudge, and after another N
// minutes, one action item. Only tool calls count as activity, never what the
// agent writes. The timers live in memory, so a restart of Cubicle starts them
// again instead of acting on old timestamps.
import type { Agent, Task } from "../../shared/types.js";
import type { Store } from "./store.js";
import { isWorkingOn } from "./tasks.js";

export interface StallWatchOptions {
  /** N, read on every check (.cubicle/config.json: nudgeAfterMinutes). */
  minutes: () => number;
  /** The clock, in milliseconds. */
  now: () => number;
  /** Sends the agent the nudge. */
  nudge: (agentId: string) => void;
}

interface Watched {
  taskId: string;
  /** The last tool call or nudge, or when the watch first saw this task. */
  since: number;
  stage: "working" | "nudged" | "asked";
  /** The card we raised, once asked. */
  cardId?: string;
}

export class StallWatch {
  private watched = new Map<string, Watched>();

  constructor(
    private readonly store: Store,
    private readonly options: StallWatchOptions,
  ) {}

  /**
   * An agent called a tool. A call reports only its start, so one that runs
   * for a long time is timed from when it began.
   */
  toolCall(agentId: string): void {
    // Working again by itself: take back our card, or it would hold the agent as waiting on you.
    const card = this.watched.get(agentId)?.cardId;
    const open = card ? this.store.snapshot().actionItems.find((i) => i.id === card && i.answer === null) : undefined;
    if (open) this.store.dismissActionItem(open.id);
    const taskId = this.store.agent(agentId)?.taskId;
    if (taskId) this.watched.set(agentId, { taskId, since: this.options.now(), stage: "working" });
  }

  /** Call every so often: nudges or escalates whoever has been quiet too long. */
  check(): void {
    const now = this.options.now();
    const minutes = this.options.minutes();
    for (const agent of this.store.agents()) {
      const task = this.taskToWorkOn(agent);
      let seen = this.watched.get(agent.id);
      if (seen && seen.taskId !== task?.id) {
        this.watched.delete(agent.id);
        seen = undefined;
      }
      if (!task) continue;
      if (this.isHeldUp(agent)) {
        // A full N minutes once they can work again. "asked" is kept: our own
        // card holds them up, and closing it must not start another round.
        if (seen && seen.stage !== "asked") this.watched.delete(agent.id);
        continue;
      }
      if (!seen) {
        this.watched.set(agent.id, { taskId: task.id, since: now, stage: "working" });
        continue;
      }
      if (seen.stage === "asked" || now - seen.since < minutes * 60_000) continue;
      if (seen.stage === "working") {
        this.watched.set(agent.id, { ...seen, since: now, stage: "nudged" });
        this.options.nudge(agent.id);
      } else {
        const card = this.store.addActionItem(
          agent.id,
          `${agent.name} seems stuck on "${task.title}": no tool use for ${minutes * 2} minutes, even after a nudge. Open their desk to see why, then answer here to tell them what to do.`,
        );
        this.watched.set(agent.id, { ...seen, stage: "asked", cardId: card.id });
      }
    }
  }

  /** The task this agent should be working on now: a builder's while they build it, a checker's while they check it. */
  private taskToWorkOn(agent: Agent): Task | undefined {
    const task = agent.taskId ? this.store.task(agent.taskId) : undefined;
    return task && isWorkingOn(agent, task) ? task : undefined;
  }

  /** A reason for being quiet that isn't a stall. */
  private isHeldUp(agent: Agent): boolean {
    // Waiting out a rate limit is quiet on purpose.
    if (!this.store.running || agent.paused || agent.outOfBudget || agent.rateLimitedUntil != null) return true;
    // An open website card can be several agents' question: the others are in alsoAsked.
    return this.store
      .snapshot()
      .actionItems.some((i) => i.answer === null && (i.agentId === agent.id || i.website?.alsoAsked?.includes(agent.id)));
  }
}
