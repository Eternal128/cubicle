// Runs the team. Agents are event-driven: each has an inbox, and when mail
// arrives and the agent isn't busy, the orchestrator runs one turn with the
// whole inbox as the prompt. While a turn runs, its events update the desk
// (status, speech bubble), the log and the agent's spend.
//
// One turn at a time per agent; agents run in parallel with each other.
import { type CostProfile, TURN_CAP_MESSAGE, type TurnSpend, turnSpend } from "../../shared/cost-profiles.js";
import type { MessageMode } from "../../shared/schemas.js";
import type { Agent, Task, TokenUsage } from "../../shared/types.js";
import type { AgentEvent, AgentRuntime, RateLimit } from "../runtime/types.js";
import type { Workspace } from "../workspace/types.js";
import { askNote, briefFor, type InboxItem, turnPrompt } from "./prompts.js";
import { PEOPLE_SEND_BACKS } from "./review.js";
import { planRateLimit, type RateLimitPlan, restingActivity, resumesAt, waitingOnRateLimit } from "./rate-limit.js";
import type { Store } from "./store.js";
import { isWorkingOn } from "./tasks.js";

export interface OrchestratorOptions {
  turnBudgetUsd: number;
  agentBudgetUsd: number;
  /** URL of an agent's MCP endpoint. */
  mcpUrl: (agentId: string) => string;
  /** Secret for an agent's MCP endpoint. */
  mcpToken: (agentId: string) => string;
  /**
   * After each turn ends, once its process is done with its working copy:
   * the place to hand an agent work that would swap its worktree mid-turn.
   */
  afterTurn?: (agentId: string) => void | Promise<void>;
  /**
   * On start, when the lead has no mail and no turn running: brings back a
   * plan still waiting for the human (its card, or the change they asked
   * for), which its saved mail can't: that only holds what it hasn't read.
   */
  resumePlan?: () => void;
  /** On start: a test run Cubicle was making for QA when it closed is lost, so QA is asked to report again. */
  resumeTestRuns?: () => void;
  /**
   * The cost profile and the team's model, read at the start of each turn
   * (Settings can change them). Left out: every agent on its own or the
   * team's model at Claude Code's default effort, as before profiles.
   */
  costPolicy?: () => { profile: CostProfile; teamModel: string | null };
  /** Resolves once no desk removal is under way for this agent (a turn picks its folder after). Left out: no waiting. */
  deskSettled?: (agentId: string) => Promise<void>;
  /** Whether agents get their skills (the config's agentSkills). Left out: they do. */
  agentSkills?: () => boolean;
  /** The task board as list_tasks shows it. A lead on a fresh session is given it first. */
  boardText?: () => string;
  /** The agent's task, spec and rules again, for the turn after its context was compacted. */
  reground?: (agentId: string) => Promise<string>;
  /** The longest wait for a rate limit to reset (the config's rateLimitMaxWaitHours). */
  rateLimitMaxWaitHours?: number;
  /** Time and timers for rate-limit waits, injected by tests. */
  clock?: Clock;
  /** At start: the agents still in a turn from before, whose MCP secrets must go on working. Called before any new turn. */
  onReattached?: (agentIds: string[]) => void;
  /** An agent called a tool: what the stall watch counts as activity. */
  onToolCall?: (agentId: string) => void;
}

export interface Clock {
  now(): number;
  /** Runs `fn` after `ms`. Returns a cancel function. */
  setTimer(fn: () => void, ms: number): () => void;
}

const REAL_CLOCK: Clock = {
  now: () => Date.now(),
  setTimer: (fn, ms) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

const BUBBLE_MAX = 80;

/**
 * The lead keeps one session, so every turn re-reads all the earlier ones and
 * costs more than the last. Once a turn costs more than this share of the
 * per-turn cap, the next one is too close to it: a fresh session starts before
 * the turn that would hit the cap and stop the lead in error.
 */
export const LEAD_FRESH_SESSION_SHARE = 0.5;

export class Orchestrator {
  private turns = new Map<string, AbortController>();
  private budgetWarned = new Set<string>();
  private idleWaiters: (() => void)[] = [];
  /** Messages delivered into running turns, in case one arrives too late and must go to the next turn. */
  private liveSent = new Map<string, { from: string; text: string; mode?: MessageMode }>();
  /**
   * The task each agent held when its turn began. A turn's cost arrives at its
   * end, and by then opening the PR or handing back a check has freed the agent.
   */
  private turnTask = new Map<string, string>();
  /** Agents whose context was compacted, with the task they held then. Their next turn gets it again. */
  private compacted = new Map<string, string>();
  /** Failed tries at re-sending each agent's task after a compaction. */
  private regroundFailures = new Map<string, number>();
  /** The task re-sent in the turn now running, to send again if a rate limit stops that turn before the agent sees it. */
  private regrounded = new Map<string, string>();
  /** Cubicle is closing and leaving the agents to finish: start nothing new. */
  private detached = false;
  /** Leads whose next turn starts a fresh session and is given the board. */
  private needsBoard = new Set<string>();
  /** Leads running the first turn of a fresh session: if it hits the cap too, they go to error, with no second reset. */
  private freshTurn = new Set<string>();
  /** Leads whose running turn hit the spending cap, to be reset when it ends. */
  private capped = new Set<string>();
  /** The inbox each running turn was started with. */
  private turnInbox = new Map<string, InboxItem[]>();
  /** Messages delivered into each running turn, by delivery id: a capped turn may not have read them. */
  private turnLive = new Map<string, Map<string, InboxItem>>();
  /** Rate limits that ended a running turn, until the turn is settled. */
  private limits = new Map<string, RateLimit>();
  /** Limited turns in a row, per agent. */
  private limitHits = new Map<string, number>();
  /** The open "rate limit, what now?" card per agent, so a question that only mentions rate limits isn't taken for it. */
  private limitAsks = new Map<string, string>();
  /** Cancels each waiting agent's resume timer. */
  private limitTimers = new Map<string, () => void>();

  constructor(
    private readonly store: Store,
    private readonly runtime: AgentRuntime,
    private readonly workspace: Workspace,
    private options: OrchestratorOptions,
  ) {}

  /**
   * Gets a message to an agent. If it's in the middle of a turn, the message
   * goes straight in and it sees it after its current step. Otherwise it waits
   * in the inbox and starts (or joins) the next turn. `messageId` is the chat
   * message, when there is one, so the UI can show Sent, Waiting and Seen.
   * `nextTurn` always uses the inbox, for news a running turn can't act on;
   * `wake: false` leaves it there without starting a turn.
   */
  notify(agentId: string, from: string, text: string, messageId?: string, options: { wake?: boolean; nextTurn?: boolean; mode?: MessageMode } = {}) {
    const { mode } = options;
    const agent = this.store.agent(agentId);
    // An Ask goes live only into an Ask turn: delivered into a Build turn, the question could still become work.
    const askIntoBuild = mode === "ask" && !agent?.askOnly;
    // A turn that was stopped is still here until its process is gone, and would take the message with it.
    const turn = this.turns.get(agentId);
    if (agent && !options.nextTurn && !askIntoBuild && turn && !turn.signal.aborted && !agent.paused && this.runtime.deliver) {
      const id = messageId ?? `notice_${globalThis.crypto.randomUUID().slice(0, 8)}`;
      if (this.runtime.deliver(agentId, id, liveMessage(from, text, askNote(agent.role, mode)))) {
        this.liveSent.set(id, { from, text, mode });
        const live = this.turnLive.get(agentId) ?? new Map<string, InboxItem>();
        this.turnLive.set(agentId, live.set(id, { from, text, ...(messageId ? { messageId } : {}), ...(options.wake === false ? { quiet: true } : {}), ...(mode ? { mode } : {}) }));
        // A Build message or other mail that needs action lets an Ask turn plan: it won't get a turn of its own.
        if (agent.askOnly && mode !== "ask" && options.wake !== false) this.store.updateAgent(agentId, { askOnly: false });
        if (messageId) this.store.updateMessage(messageId, { delivery: "live" });
        this.store.log(agentId, "system", `Message from ${from} delivered mid-turn`);
        return;
      }
    }
    // News that needs no action waits for the agent's next turn instead of starting one.
    const quiet = options.wake === false;
    this.store.setMail(agentId, [...this.store.mail(agentId), { from, text, messageId, ...(quiet ? { quiet } : {}), ...(mode ? { mode } : {}) }]);
    if (messageId) this.store.updateMessage(messageId, { delivery: "waiting" });
    if (!quiet) this.schedule(agentId);
  }

  start() {
    if (this.store.running) return;
    this.store.setRunning(true);
    for (const agent of this.store.agents()) {
      if (agent.paused || this.turns.has(agent.id)) continue;
      this.store.updateAgent(agent.id, { status: this.hasOpenQuestion(agent.id) ? "waiting" : "idle", activity: null });
    }
    // A wait that was on when Cubicle or the team stopped carries on (or ends now, if its time has passed).
    for (const agent of this.store.agents()) if (agent.rateLimitedUntil != null) this.waitUntil(agent.id, agent.rateLimitedUntil);
    this.resumeUnfinishedWork();
    for (const agent of this.store.agents()) this.schedule(agent.id);
  }

  /**
   * After a stop or a restart of Cubicle, workers that were mid-task and
   * checkers that were mid-check get a note to carry on (their worktree and
   * session are as they left them), and the lead hears about backlog waiting for free workers, or about its plan
   * if one still waits for the human. Agents waiting on the human are left
   * alone until the answer arrives.
   */
  private resumeUnfinishedWork() {
    for (const worker of this.store.workers()) {
      const task = worker.taskId ? this.store.task(worker.taskId) : undefined;
      if (!task || (task.status !== "assigned" && task.status !== "in_progress")) continue;
      if (this.hasOpenQuestion(worker.id) || needsTurn(this.store.mail(worker.id)) || this.isRateLimited(worker.id)) continue;
      this.notify(
        worker.id,
        "Cubicle",
        `Cubicle was restarted and its tools work again. Carry on with ${task.id} "${task.title}" on ${task.branch}: your worktree is as you left it. Check git status and git log first; if your work is committed and tested, open_pull_request.`,
      );
    }
    for (const agent of this.store.checkers()) {
      const task = this.unfinishedCheck(agent);
      if (!task || this.hasOpenQuestion(agent.id) || needsTurn(this.store.mail(agent.id)) || this.isRateLimited(agent.id)) continue;
      this.notify(agent.id, "Cubicle", `Cubicle was restarted and its tools work again. ${carryOnChecking(task)}`);
    }
    const lead = this.store.lead();
    this.options.resumeTestRuns?.();
    // Even while rate limited: the notice it sends waits in the inbox until the limit resets.
    if (!this.turns.has(lead.id) && !needsTurn(this.store.mail(lead.id))) this.options.resumePlan?.();
    const backlog = this.store.assignable().length;
    const free = this.store.workers().filter((w) => !w.taskId).length;
    if (backlog > 0 && free > 0 && !needsTurn(this.store.mail(lead.id)) && !this.hasOpenQuestion(lead.id)) {
      this.notify(lead.id, "Cubicle", `Cubicle was restarted. ${backlog} task(s) wait in the backlog and ${free} worker(s) are free.`);
    }
  }

  stop() {
    if (!this.store.running) return;
    this.store.setRunning(false);
    this.cancelTimers();
    for (const controller of this.turns.values()) controller.abort();
    for (const agent of this.store.agents()) this.store.updateAgent(agent.id, { status: "off", activity: null });
  }

  /** The human pauses one agent: its current turn stops, its mail waits. */
  pause(agentId: string) {
    const agent = this.requireAgent(agentId);
    this.turns.get(agent.id)?.abort();
    this.store.updateAgent(agent.id, { paused: true, status: "off", activity: "Paused" });
    this.store.log(agent.id, "system", "Paused by you");
  }

  /** Back to work: picks up any mail that arrived while paused. */
  resume(agentId: string) {
    const agent = this.requireAgent(agentId);
    this.store.updateAgent(agent.id, {
      paused: false,
      status: this.store.running ? (this.hasOpenQuestion(agent.id) ? "waiting" : "idle") : "off",
      activity: restingActivity(agent),
    });
    this.store.log(agent.id, "system", "Resumed");
    const check = this.unfinishedCheck(agent);
    // Pausing threw the turn away. Nobody else can finish the check they hold, so they're told to.
    if (check && this.store.running && !this.hasOpenQuestion(agent.id) && !needsTurn(this.store.mail(agent.id))) {
      this.notify(agent.id, "Cubicle", `You were paused and can work again. ${carryOnChecking(check)}`);
    } else this.schedule(agent.id);
  }

  /** The task whose check this checker holds and hasn't reported on. */
  private unfinishedCheck(agent: Agent): Task | undefined {
    const task = agent.role !== "worker" && agent.taskId ? this.store.task(agent.taskId) : undefined;
    return task && isWorkingOn(agent, task) ? task : undefined;
  }

  /**
   * A fresh start for one agent: stops its turn and forgets its Claude Code
   * session (a clean context), keeping its task, branch and work. A worker
   * mid-task, or a checker mid-check, is told to pick it up again.
   */
  restart(agentId: string) {
    const agent = this.requireAgent(agentId);
    this.turns.get(agent.id)?.abort();
    this.compacted.delete(agent.id); // a fresh session has nothing compacted: the restart notice says where to start
    this.clearRateLimit(agent.id); // you asked for a fresh try: stop waiting
    this.store.updateAgent(agent.id, { sessionId: null, context: undefined, paused: false, status: this.store.running ? "idle" : "off", activity: null });
    this.store.log(agent.id, "system", "Restarted with a fresh session");
    const task = agent.taskId ? this.store.task(agent.taskId) : undefined;
    if (task && (task.status === "assigned" || task.status === "in_progress")) {
      this.notify(
        agent.id,
        "Cubicle",
        `You were restarted with a fresh session. Your task is ${task.id} "${task.title}" on ${task.branch}, and your worktree is as you left it. Run get_my_task, check git status and git log, then carry on.`,
      );
    } else if (task && this.unfinishedCheck(agent)) {
      this.notify(agent.id, "Cubicle", `You were restarted with a fresh session. ${carryOnChecking(task)}`);
    } else {
      this.schedule(agent.id);
    }
  }

  private requireAgent(agentId: string) {
    const agent = this.store.agent(agentId);
    if (!agent) throw new Error(`No agent ${agentId}.`);
    return agent;
  }

  /** New budgets from Settings. Agents stopped at the old cap carry on if they're under the new one. */
  setBudgets(turnBudgetUsd: number, agentBudgetUsd: number) {
    this.options = { ...this.options, turnBudgetUsd, agentBudgetUsd };
    for (const id of [...this.budgetWarned]) {
      const agent = this.store.agent(id);
      if (!agent || agent.costUsd < agentBudgetUsd) {
        this.budgetWarned.delete(id);
        if (agent?.outOfBudget) this.store.updateAgent(id, { outOfBudget: false });
        if (agent && agent.status === "waiting" && !this.hasOpenQuestion(id)) this.store.updateAgent(id, { status: "idle", activity: null });
        this.schedule(id);
      }
    }
  }

  /** A worker left the team (Settings): stop it and drop its mail. */
  forget(agentId: string) {
    this.turns.get(agentId)?.abort();
    this.store.setMail(agentId, []);
    this.clearRateLimit(agentId);
    this.budgetWarned.delete(agentId);
    this.compacted.delete(agentId);
    this.regroundFailures.delete(agentId);
  }

  /**
   * After a restart: follows again the turns that kept running while Cubicle
   * was closed (and catches up on any that finished meanwhile), then starts
   * the team around them. Returns who was picked back up.
   */
  reattach(): string[] {
    const names: string[] = [];
    for (const run of this.runtime.reattach?.() ?? []) {
      const agent = this.store.agent(run.agentId);
      const controller = new AbortController();
      if (!agent || this.turns.has(run.agentId)) {
        // A worker who has since left the team: stop the turn and drop it.
        controller.abort();
        void (async () => {
          for await (const event of run.follow(controller.signal)) void event;
        })();
        continue;
      }
      names.push(agent.name);
      this.turns.set(agent.id, controller);
      this.store.updateAgent(agent.id, { status: "working", activity: "Picking up where they left off" });
      this.store.log(agent.id, "system", "Kept working while Cubicle was closed");
      // Its cost still counts toward the task it holds (the best record left after a restart).
      if (agent.taskId) this.turnTask.set(agent.id, agent.taskId);
      else this.turnTask.delete(agent.id);
      void this.consume(agent, run.follow(controller.signal), controller).finally(() => this.turnEnded(agent.id));
    }
    this.options.onReattached?.(this.busyAgents());
    if (names.length > 0) {
      this.store.setResumed(names);
      this.start();
    }
    return names;
  }

  /**
   * Cubicle is closing but the agents keep working: stop following their
   * turns without stopping them, and start nothing new. The next start
   * picks them up with reattach().
   */
  detach() {
    this.detached = true;
    this.cancelTimers();
    this.runtime.detach?.();
  }

  /** Who is in the middle of a turn right now. */
  busyAgents(): string[] {
    return [...this.turns.keys()];
  }

  isBusy(agentId: string): boolean {
    return this.turns.has(agentId);
  }

  pendingMail(agentId: string): number {
    return this.store.mail(agentId).length;
  }

  /** Resolves when no agent is running a turn and no inbox has mail (tests, demo). */
  whenIdle(): Promise<void> {
    if (this.isQuiet()) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private isQuiet(): boolean {
    return (
      this.turns.size === 0 &&
      this.settling === 0 &&
      this.store.agents().every((a) => !needsTurn(this.store.mail(a.id)) || !this.store.running || a.paused || this.isRateLimited(a.id))
    );
  }

  private checkQuiet() {
    if (!this.isQuiet()) return;
    const waiters = this.idleWaiters.splice(0);
    for (const resolve of waiters) resolve();
  }

  private hasOpenQuestion(agentId: string): boolean {
    return this.store.snapshot().actionItems.some((i) => i.agentId === agentId && i.answer === null);
  }

  private schedule(agentId: string) {
    if (this.detached || !this.store.running || this.turns.has(agentId)) return;
    if (this.store.agent(agentId)?.paused) return; // mail waits until resumed
    if (this.isRateLimited(agentId)) return; // and until a rate limit resets
    const inbox = this.store.mail(agentId);
    if (!needsTurn(inbox)) return; // quiet news rides along with the next real turn
    const agent = this.store.agent(agentId);
    if (!agent) return;

    if (agent.costUsd >= this.options.agentBudgetUsd) {
      this.store.updateAgent(agentId, { outOfBudget: true });
      if (!this.budgetWarned.has(agentId)) {
        this.budgetWarned.add(agentId);
        this.store.updateAgent(agentId, { status: "waiting", activity: "Out of budget" });
        this.store.addActionItem(
          agentId,
          `${agent.name} has spent $${agent.costUsd.toFixed(2)}, which reaches the $${this.options.agentBudgetUsd.toFixed(2)} budget, so they've stopped. To let them continue, raise the budget per agent in Settings (or agentBudgetUsd in .cubicle/config.json).`,
        );
      }
      return;
    }

    // The budget can also be raised while Cubicle is closed, so clear it here too.
    if (agent.outOfBudget) this.store.updateAgent(agentId, { outOfBudget: false });
    // Ask and Build mail never share a turn: a turn with any Build mail may plan, and the
    // question would become work. Take the mail up to where it changes, in order; the rest waits.
    const firstIsAsk = inbox.find((item) => !item.quiet)?.mode === "ask";
    const cut = inbox.findIndex((item) => !item.quiet && (item.mode === "ask") !== firstIsAsk);
    const items = cut === -1 ? [...inbox] : inbox.slice(0, cut);
    this.store.setMail(agentId, inbox.slice(items.length));
    const controller = new AbortController();
    this.turns.set(agentId, controller);
    void this.runTurn(agent, items, controller).finally(() => this.turnEnded(agentId));
  }

  private turnEnded(agentId: string) {
    this.turns.delete(agentId);
    const after = this.options.afterTurn;
    if (!after || this.detached) {
      this.schedule(agentId);
      this.checkQuiet();
      return;
    }
    // Not quiet until the after-turn work is done: it can hand out more work.
    this.settling++;
    void Promise.resolve()
      .then(() => after(agentId))
      .catch((error: unknown) => this.store.log(agentId, "error", `After the turn: ${(error as Error).message}`))
      .finally(() => {
        this.settling--;
        this.schedule(agentId);
        this.checkQuiet();
      });
  }

  /** After-turn work still running. */
  private settling = 0;

  /**
   * A builder or checker starting a different task gets a new Claude Code
   * session. The old one holds every earlier task, and a resumed session
   * re-reads all of it on every step. Within a task the session is kept, so
   * review rounds still remember the work. The lead keeps its session: the
   * plan is its job.
   */
  private freshSessionForNewTask(agent: Agent): Agent {
    if (agent.role === "lead" || !agent.sessionId || !agent.taskId || agent.sessionTaskId === agent.taskId) return agent;
    if (agent.sessionTaskId === undefined) return agent; // a session from before Cubicle tracked this: it's labelled on this turn
    this.store.updateAgent(agent.id, { sessionId: null, sessionTaskId: null, context: undefined });
    this.store.log(agent.id, "system", `Fresh session for ${agent.taskId}`);
    return { ...agent, sessionId: null, sessionTaskId: null, context: undefined };
  }

  /**
   * Clears the lead's session so its next turn starts fresh, with the board
   * re-sent first. One function for the board so a post-compaction re-send can use it.
   */
  private freshLeadSession(agentId: string, why: string) {
    // The context gauge was the old session's: the fresh one starts empty.
    this.store.updateAgent(agentId, { sessionId: null, sessionTaskId: null, context: undefined });
    this.needsBoard.add(agentId);
    this.store.log(agentId, "system", why);
  }

  /**
   * A lead turn hit the cap: start a fresh session, and give the next turn the
   * mail this one was given, and the messages delivered into it, as they were.
   * The work they asked for wasn't done, so that turn starts straight away, with
   * Ask and Build mail still apart. It's on the fresh session: if it hits the cap
   * too, it's an error, so this happens once. `turn` is what it cost, when known.
   */
  private resetAfterCap(agentId: string, turn: number | null) {
    this.capped.delete(agentId);
    const cap = this.options.turnBudgetUsd;
    this.freshLeadSession(agentId, `Fresh session: last turn cost $${(turn ?? cap).toFixed(2)} of the $${cap.toFixed(2)} turn cap`);
    const again = [...(this.turnInbox.get(agentId) ?? []), ...(this.turnLive.get(agentId)?.values() ?? [])];
    this.turnInbox.delete(agentId);
    this.turnLive.delete(agentId);
    for (const item of again) if (item.messageId && this.store.message(item.messageId)) this.store.updateMessage(item.messageId, { delivery: "waiting" });
    this.store.setMail(agentId, [...again, ...this.store.mail(agentId)]);
  }

  /** The board, as a notice ahead of the mail (like the task re-send after a compaction). None if no board source is wired. */
  private boardNotice(): InboxItem[] {
    const board = this.options.boardText?.();
    return board ? [{ from: "Cubicle", text: `Your session was reset to keep it small. The task board right now:\n${board}` }] : [];
  }

  /** This turn's model and effort, from the cost profile. */
  private spendFor(agent: Agent): TurnSpend {
    const policy = this.options.costPolicy?.();
    const task = agent.taskId ? this.store.task(agent.taskId) : undefined;
    return turnSpend({ role: agent.role, profile: policy?.profile, agentModel: agent.model, teamModel: policy?.teamModel, sendBacks: task ? sendBacks(task) : 0 });
  }

  private async cwdFor(agent: Agent): Promise<string> {
    if (agent.role === "lead") return this.workspace.root;
    if (agent.branch) {
      const desk = await this.workspace.createDesk(agent.name, agent.branch);
      if (desk.saved) this.store.addMessage("Cubicle", "human", desk.saved);
      return desk.path;
    }
    return this.workspace.lobbyPath(agent.name);
  }

  /**
   * The folder to start in, and the agent record it was worked out from. Read
   * from the store right now, after any desk removal under way, because the
   * record at schedule time can be stale: a checker released since then has no
   * branch, and its desk is gone. If the record changes while the desk is being
   * made, it's worked out again (a few times at most, then the lobby, which
   * never fails a turn).
   */
  private async startPlace(agentId: string): Promise<{ agent: Agent; cwd: string }> {
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.options.deskSettled?.(agentId); // runTurn waited too; a removal may have started since
      const agent = this.store.agent(agentId);
      if (!agent) throw new Error(`Agent ${agentId} is gone`);
      const cwd = await this.cwdFor(agent);
      const after = this.store.agent(agentId);
      if (after && after.branch === agent.branch) return { agent: after, cwd };
    }
    const agent = this.store.agent(agentId);
    if (!agent) throw new Error(`Agent ${agentId} is gone`);
    return { agent, cwd: await this.workspace.lobbyPath(agent.name) };
  }

  private async runTurn(agent: Agent, inbox: InboxItem[], controller: AbortController) {
    const { store } = this;
    store.updateAgent(agent.id, { status: "thinking", activity: "Reading the inbox" });
    // A desk being removed (a released checker's) finishes first. Paused or stopped meanwhile, this turn
    // doesn't start, and its mail goes back to wait.
    await this.options.deskSettled?.(agent.id);
    if (controller.signal.aborted || !store.running) {
      // Not for an agent removed meanwhile: mail nobody can read would keep the team from going quiet.
      if (store.agent(agent.id)) store.setMail(agent.id, [...inbox, ...store.mail(agent.id)]);
      return this.finishTurn(agent, false, controller);
    }
    for (const item of inbox) if (item.messageId && store.message(item.messageId)) store.updateMessage(item.messageId, { delivery: "seen" });
    agent = this.freshSessionForNewTask(store.agent(agent.id) ?? agent);
    if (agent.role === "lead") {
      // Quiet news never starts a turn, so it doesn't turn a question into a request to build.
      store.updateAgent(agent.id, { askOnly: inbox.filter((item) => !item.quiet).every((item) => item.mode === "ask") });
    }
    this.turnInbox.set(agent.id, inbox);
    const fresh = agent.role === "lead" && this.needsBoard.delete(agent.id);
    const board = fresh ? this.boardNotice() : [];
    if (fresh) this.freshTurn.add(agent.id);
    else this.freshTurn.delete(agent.id);
    const spend = this.spendFor(agent);
    const on = [spend.model, spend.effort && `${spend.effort} effort`].filter(Boolean).join(", ");
    store.log(agent.id, "system", `Turn ${agent.turns + 1}: ${inbox.map((i) => `from ${i.from}`).join(", ")}${on ? ` · on ${on}` : ""}`);

    let failed = false;
    try {
      const place = await this.startPlace(agent.id);
      agent = place.agent;
      const { cwd } = place;
      const lead = store.lead();
      const skills = this.options.agentSkills?.() ?? true;
      const brief = briefFor(agent, {
        skills,
        repoName: this.workspace.repoName,
        leadName: lead.name,
        workers: store.workers().map((w) => ({ name: w.name, skill: w.skill })),
        stack: store.stack(),
        cwd,
      });
      const remaining = this.options.agentBudgetUsd - agent.costUsd;
      const onTask = store.agent(agent.id)?.taskId;
      if (onTask) this.turnTask.set(agent.id, onTask);
      else this.turnTask.delete(agent.id);
      const again = await this.regrounding(agent.id);
      return await this.consume(agent, this.runtime.runTurn({
        agent: { ...agent },
        prompt: turnPrompt(agent, [...board, ...again, ...inbox]),
        brief,
        cwd,
        mcpUrl: this.options.mcpUrl(agent.id),
        mcpToken: this.options.mcpToken(agent.id),
        budgetUsd: Math.max(0.01, Math.min(this.options.turnBudgetUsd, remaining)),
        ...(this.options.costPolicy ? { spend } : {}),
        skills,
        signal: controller.signal,
      }), controller);
    } catch (error) {
      failed = true;
      store.log(agent.id, "error", (error as Error).message);
    }
    this.finishTurn(agent, failed, controller);
  }

  /**
   * After a compaction: the agent's task again, once, ahead of this turn's mail.
   * Nothing if it has since been freed or moved to another task. A failure is
   * logged and tried again next turn, without losing this turn's mail.
   */
  private async regrounding(agentId: string): Promise<InboxItem[]> {
    const taskId = this.compacted.get(agentId);
    if (!taskId || !this.options.reground) return [];
    if (this.store.agent(agentId)?.taskId !== taskId) {
      this.compacted.delete(agentId);
      return [];
    }
    try {
      const text = await this.options.reground(agentId);
      this.compacted.delete(agentId);
      this.regrounded.set(agentId, taskId);
      this.regroundFailures.delete(agentId);
      return [{ from: "Cubicle", text }];
    } catch (error) {
      // One more try on the next turn, then give up: a failure that keeps happening (a branch
      // gone, say) shouldn't log on every turn the agent takes.
      const tries = (this.regroundFailures.get(agentId) ?? 0) + 1;
      if (tries >= 2) {
        this.compacted.delete(agentId);
        this.regroundFailures.delete(agentId);
      } else this.regroundFailures.set(agentId, tries);
      this.store.log(agentId, "error", `Couldn't re-send the task: ${(error as Error).message}`);
      return [];
    }
  }

  /** Applies a turn's events until it ends, then settles the agent's status. */
  private async consume(agent: Agent, events: AsyncIterable<AgentEvent>, controller: AbortController) {
    let failed = false;
    try {
      for await (const event of events) {
        if (controller.signal.aborted) break; // paused or restarted: ignore the rest of this turn
        if (this.detached) return; // Cubicle is closing; the turn carries on without us
        if (this.apply(agent.id, event)) failed = true;
      }
    } catch (error) {
      failed = true;
      this.store.log(agent.id, "error", (error as Error).message);
    }
    this.finishTurn(agent, failed, controller);
  }

  private finishTurn(agent: Agent, failed: boolean, controller: AbortController) {
    const { store } = this;
    if (this.detached) return;
    // A capped turn whose cost never arrived: its `done` would have reset the session already.
    if (this.capped.has(agent.id) && !controller.signal.aborted && store.running) this.resetAfterCap(agent.id, null);
    this.capped.delete(agent.id);
    this.turnInbox.delete(agent.id);
    this.turnLive.delete(agent.id);
    this.freshTurn.delete(agent.id);
    const limit = this.limits.get(agent.id);
    this.limits.delete(agent.id);
    const regrounded = this.regrounded.get(agent.id);
    this.regrounded.delete(agent.id);

    if (!store.running) return; // stop() already reset the desk
    const current = store.agent(agent.id);
    if (!current) return;
    if (current.paused) {
      store.updateAgent(agent.id, { status: "off", activity: "Paused", turns: current.turns + 1 });
      return;
    }
    if (controller.signal.aborted) failed = false; // restarted: not a failure
    // A limited turn may never have reached the model: the task goes again with the next one.
    if (limit && failed && regrounded && !this.compacted.has(agent.id)) this.compacted.set(agent.id, regrounded);
    if (limit && failed && this.handleRateLimit(agent.id, limit, current.turns + 1)) return;
    if (!failed) this.limitHits.delete(agent.id);
    store.updateAgent(agent.id, {
      status: this.hasOpenQuestion(agent.id) ? "waiting" : failed ? "error" : "idle",
      activity: failed ? "Something went wrong (see log)" : null,
      turns: current.turns + 1,
      ...(current.askOnly ? { askOnly: false } : {}),
    });
  }

  /**
   * After a lead turn's cost is counted: a fresh session if it hit the cap, or
   * cost more than LEAD_FRESH_SESSION_SHARE of it. An unknown cost, a paused or
   * restarted turn, and a turn on a fresh session that hit the cap don't reset.
   */
  private checkLeadSession(agentId: string, turn: number | null) {
    const stopped = this.turns.get(agentId)?.signal.aborted || this.store.agent(agentId)?.paused;
    if (stopped) return;
    if (this.capped.has(agentId)) return this.resetAfterCap(agentId, turn);
    const cap = this.options.turnBudgetUsd;
    if (turn === null || turn <= LEAD_FRESH_SESSION_SHARE * cap) return;
    this.freshLeadSession(agentId, `Fresh session: last turn cost $${turn.toFixed(2)} of the $${cap.toFixed(2)} turn cap`);
  }

  /** True while an agent waits for a rate limit to reset. Don't nudge it. */
  isRateLimited(agentId: string): boolean {
    const agent = this.store.agent(agentId);
    return !!agent && waitingOnRateLimit(agent);
  }

  /** Starts waiting and returns true, or raises an action item and returns false. */
  private handleRateLimit(agentId: string, limit: RateLimit, turns: number): boolean {
    const { store } = this;
    const hits = (this.limitHits.get(agentId) ?? 0) + 1;
    this.limitHits.set(agentId, hits);
    const capHours = this.options.rateLimitMaxWaitHours ?? 6;
    const plan = planRateLimit(limit, this.clock.now(), capHours * 3_600_000, hits);
    if (plan.kind === "ask") {
      const open = this.limitAsks.get(agentId);
      const asked = open !== undefined && store.snapshot().actionItems.some((i) => i.id === open && i.answer === null);
      if (!asked) this.limitAsks.set(agentId, store.addActionItem(agentId, rateLimitQuestion(store.agent(agentId)!.name, plan, capHours)).id);
      return false;
    }
    store.updateAgent(agentId, { status: this.hasOpenQuestion(agentId) ? "waiting" : "idle", rateLimitedUntil: plan.until, turns });
    store.log(agentId, "system", restingActivity({ rateLimitedUntil: plan.until })!);
    this.waitUntil(agentId, plan.until);
    return true;
  }

  private get clock(): Clock {
    return this.options.clock ?? REAL_CLOCK;
  }

  private waitUntil(agentId: string, until: number) {
    this.limitTimers.get(agentId)?.();
    if (!this.store.agent(agentId)?.paused) this.store.updateAgent(agentId, { activity: restingActivity({ rateLimitedUntil: until }) });
    this.limitTimers.set(agentId, this.clock.setTimer(() => this.rateLimitOver(agentId), Math.max(0, until - this.clock.now())));
  }

  private rateLimitOver(agentId: string) {
    this.clearRateLimit(agentId);
    const agent = this.store.agent(agentId);
    if (!agent) return;
    if (!agent.paused) this.store.updateAgent(agentId, { activity: null });
    const task = agent.taskId ? this.store.task(agent.taskId) : undefined;
    const carryOn =
      task && (task.status === "assigned" || task.status === "in_progress")
        ? `Carry on with ${task.id} "${task.title}" on ${task.branch}: your worktree is as you left it. Check git status and git log first.`
        : "Carry on with what you were doing when it stopped you.";
    this.notify(agentId, "Cubicle", `The rate limit has reset. ${carryOn}`);
  }

  private clearRateLimit(agentId: string) {
    this.limitTimers.get(agentId)?.();
    this.limitTimers.delete(agentId);
    if (this.isRateLimited(agentId)) this.store.updateAgent(agentId, { rateLimitedUntil: null });
  }

  private cancelTimers() {
    for (const cancel of this.limitTimers.values()) cancel();
    this.limitTimers.clear();
  }

  /** Applies one runtime event. Returns true if it was an error. */
  private apply(agentId: string, event: AgentEvent): boolean {
    const { store } = this;
    switch (event.type) {
      case "session": {
        // The task this session works on: a builder's or checker's next task starts a new one.
        const agent = store.agent(agentId);
        const sessionTaskId = agent && agent.role !== "lead" ? (this.turnTask.get(agentId) ?? agent.taskId) : null;
        const stale = agent?.sessionId !== event.sessionId ? { context: undefined } : {};
        store.updateAgent(agentId, { sessionId: event.sessionId, sessionTaskId, ...stale });
        return false;
      }
      case "context": {
        const last = store.agent(agentId)?.context;
        // The window size arrives when a turn ends: keep it while the model is the same.
        const window = last && last.model === event.model ? last.window : null;
        store.updateAgent(agentId, { context: { used: event.used, model: event.model, window } });
        return false;
      }
      case "context_window": {
        const last = store.agent(agentId)?.context;
        if (last?.model === event.model) store.updateAgent(agentId, { context: { ...last, window: event.window } });
        return false;
      }
      case "compaction": {
        const taskId = store.agent(agentId)?.taskId;
        if (taskId) this.compacted.set(agentId, taskId);
        store.log(agentId, "system", "Context compacted");
        return false;
      }
      case "thinking":
        store.updateAgent(agentId, { status: "thinking" });
        return false;
      case "text":
        store.log(agentId, "text", event.text);
        store.updateAgent(agentId, { status: "thinking", activity: bubble(event.text) });
        return false;
      case "tool":
        this.options.onToolCall?.(agentId);
        store.log(agentId, "tool", event.summary);
        store.updateAgent(agentId, { status: "working", activity: event.summary });
        return false;
      case "tool_error":
        store.log(agentId, "error", `${event.name}: ${event.message}`);
        return false;
      case "seen":
        this.liveSent.delete(event.messageId);
        if (store.message(event.messageId)) store.updateMessage(event.messageId, { delivery: "seen" });
        return false;
      case "undelivered": {
        // It reached the turn as it was closing: it starts the next one instead.
        const sent = this.liveSent.get(event.messageId);
        this.liveSent.delete(event.messageId);
        this.turnLive.get(agentId)?.delete(event.messageId); // it goes to the next turn below, once
        if (!sent) return false;
        const messageId = store.message(event.messageId) ? event.messageId : undefined;
        store.setMail(agentId, [...store.mail(agentId), { from: sent.from, text: sent.text, messageId, ...(sent.mode ? { mode: sent.mode } : {}) }]);
        if (messageId) store.updateMessage(messageId, { delivery: "waiting" });
        return false;
      }
      case "input_echo":
        return false;
      case "done": {
        const agent = store.agent(agentId);
        if (agent) {
          const spent = turnCost(agent, event);
          const turn = Math.max(0, spent.costUsd - agent.costUsd); // read before the update: `agent` is the live record
          // A builder's or checker's turn counts toward the task it began on (or, if it began
          // on none, the one it holds now). The lead's turns are planning, not any one task.
          const taskId = this.turnTask.get(agentId) ?? agent.taskId;
          store.updateAgent(agentId, { ...spent, ...turnTokens(agent, event) });
          if (taskId && agent.role !== "lead") store.addTaskCost(taskId, agent.role, event.costUsd === null ? null : turn);
          if (agent.role === "lead") this.checkLeadSession(agentId, event.costUsd === null ? null : turn);
        }
        this.turnTask.delete(agentId);
        if (event.summary) store.log(agentId, "result", event.summary);
        return false;
      }
      case "error":
        store.log(agentId, "error", event.message);
        // The lead's first cap hit gets a fresh session instead of an error. On a fresh one it's an error, so there's no loop of resets.
        if (event.message === TURN_CAP_MESSAGE && store.agent(agentId)?.role === "lead" && !this.freshTurn.has(agentId)) {
          this.capped.add(agentId);
          return false;
        }
        if (event.rateLimit) this.limits.set(agentId, event.rateLimit);
        return true;
    }
  }
}

/** What a checker hears when its turn was cut off before it reported. */
function carryOnChecking(task: Task): string {
  return `You're still checking ${task.id} "${task.title}", and your worktree is as you left it. Run get_my_task for the details, finish the check, then report it: the task waits for you.`;
}

function rateLimitQuestion(name: string, plan: Extract<RateLimitPlan, { kind: "ask" }>, capHours: number): string {
  const why =
    plan.reason === "too_far"
      ? `it doesn't reset until ${resumesAt(plan.resetsAt)}, more than the ${capHours} hours Cubicle waits (rateLimitMaxWaitHours in .cubicle/config.json)`
      : plan.reason === "unknown"
        ? "Cubicle can't tell when it resets"
        : "it keeps being limited after the reported reset time";
  return `${name} hit a rate limit and stopped: ${why}. Reply here when they should try again.`;
}

/**
 * How many times a task has come back to its builder: each request for
 * changes, QA's failure while it stands, and the send-back it is on now when a
 * person asked for it (your comments, or review comments on the pull request).
 */
export function sendBacks(task: Pick<Task, "reviews" | "qa" | "sentBack">): number {
  const asked = Object.values(task.reviews ?? {}).reduce((n, review) => n + (review?.changesAsked ?? 0), 0);
  const byPeople = task.sentBack && PEOPLE_SEND_BACKS.includes(task.sentBack) ? 1 : 0;
  return asked + (task.qa && !task.qa.passed ? 1 : 0) + byPeople;
}

/** Does this inbox hold anything that should start a turn (not just quiet news)? */
function needsTurn(inbox: readonly InboxItem[]): boolean {
  return inbox.some((item) => !item.quiet);
}

/**
 * What a finished turn adds to an agent's spend. A running session total
 * counts only what's new since the last total seen for the same session (a
 * different or new session starts from zero), so resumed turns aren't
 * counted again and again.
 */
export function turnCost(
  agent: Pick<Agent, "costUsd" | "sessionId" | "sessionCost">,
  done: { costUsd: number | null; sessionTotal?: true },
): Pick<Agent, "costUsd" | "sessionCost" | "costUnknown"> {
  // No price reported (Codex): the dollars stay as they were, and the agent's cost is marked unknown rather than shown as $0.
  if (done.costUsd === null) return { costUsd: agent.costUsd, sessionCost: agent.sessionCost, costUnknown: true };
  if (!done.sessionTotal) return { costUsd: round(agent.costUsd + done.costUsd), sessionCost: agent.sessionCost };
  const before = agent.sessionId && agent.sessionCost?.sessionId === agent.sessionId ? agent.sessionCost.usd : 0;
  const turn = Math.max(0, done.costUsd - before);
  return {
    costUsd: round(agent.costUsd + turn),
    sessionCost: agent.sessionId ? { sessionId: agent.sessionId, usd: done.costUsd } : agent.sessionCost,
  };
}

const NO_TOKENS: TokenUsage = { input: 0, cachedInput: 0, output: 0, reasoningOutput: 0 };
const TOKEN_KEYS = Object.keys(NO_TOKENS) as (keyof TokenUsage)[];

/**
 * What a finished turn adds to an agent's token count, counted like turnCost:
 * a session's running total adds only what's new since the last total seen
 * for that session. A total lower than the last one means the runtime started
 * counting again, so it's all new.
 */
export function turnTokens(
  agent: Pick<Agent, "sessionId" | "tokens" | "sessionTokens">,
  done: { tokens?: TokenUsage; sessionTotal?: true },
): Pick<Agent, "tokens" | "sessionTokens"> {
  if (!done.tokens) return {};
  const reported = done.tokens;
  const sum = (a: TokenUsage, b: TokenUsage) => Object.fromEntries(TOKEN_KEYS.map((k) => [k, a[k] + b[k]])) as unknown as TokenUsage;
  if (!done.sessionTotal) return { tokens: sum(agent.tokens ?? NO_TOKENS, reported), sessionTokens: agent.sessionTokens };
  const last = agent.sessionId && agent.sessionTokens?.sessionId === agent.sessionId ? agent.sessionTokens.tokens : NO_TOKENS;
  const restarted = TOKEN_KEYS.some((k) => reported[k] < last[k]);
  const turn = restarted ? reported : (Object.fromEntries(TOKEN_KEYS.map((k) => [k, reported[k] - last[k]])) as unknown as TokenUsage);
  return {
    tokens: sum(agent.tokens ?? NO_TOKENS, turn),
    sessionTokens: agent.sessionId ? { sessionId: agent.sessionId, tokens: reported } : agent.sessionTokens,
  };
}

/** How a message reads when it arrives in the middle of a turn. */
export function liveMessage(from: string, text: string, note: string | null = null): string {
  return `Message from ${from} while you were working:\n${text.trim()}\n\n${note ? `(${note}.)\n` : ""}Take it into account: if it changes what you're doing, adjust; otherwise carry on.`;
}

function bubble(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > BUBBLE_MAX ? `${line.slice(0, BUBBLE_MAX - 1)}…` : line;
}

function round(usd: number): number {
  return Math.round(usd * 10_000) / 10_000;
}
