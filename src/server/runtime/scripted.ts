// A deterministic fake team for `cubicle --demo`, the hosted demo and tests.
// No model, no network, no cost. The lead plans whatever the visitor asks for
// (demo-planner.ts), briefs each worker, and the workers read, edit, test,
// sometimes stop to ask the human something, and open pull requests.
//
// It calls the same ToolHost as real agents (via MCP), so the demo exercises
// the real checks: the state machine, branch rules, trailer checks and all.
import { type AgentSkill, packSkillId, skillsFor } from "../../shared/agent-skills.js";
import { pickTaskFor } from "../../shared/skills.js";
import type { Agent, Task } from "../../shared/types.js";
import type { Store } from "../core/store.js";
import { type ToolHost, ToolError } from "../core/tool-host.js";
import type { MemoryWorkspace } from "../workspace/memory.js";
import { type AuditGate, type AuditorRole, checker, isAuditor } from "../../shared/checkers.js";
import { choicesFor, criteriaFor, type DemoTask, isSmallTalk, issueFrom, issuePlan, planFor, POLISH_STORE_TASKS, specFor, taskToDrop } from "./demo-planner.js";
import { summarizeTool } from "./tool-summary.js";
import type { AgentEvent, AgentRuntime, TurnRequest } from "./types.js";

export type { DemoTask } from "./demo-planner.js";

/** The plan behind the demo's suggested request (tests use it). */
export const DEMO_TASKS = POLISH_STORE_TASKS;

export interface ScriptedOptions {
  store: Store;
  tools: () => ToolHost;
  workspace: MemoryWorkspace;
  /** Milliseconds per step. 0 in tests. */
  stepMs?: number;
  /** The time, for the pretend rate limit's reset. Tests inject theirs. */
  now?: () => number;
}

const COST_PER_TURN = 0.03;

/** Everything the human wrote in this turn's inbox, oldest first. */
export function humanRequests(prompt: string): string[] {
  return prompt
    .split(/\n\n---\n\n/)
    .map((part) => /From human:\n([\s\S]*)/.exec(part)?.[1]?.split(/\n\n(?:Act on this|When you)/)[0]?.trim() ?? "")
    .filter(Boolean);
}

/** Does this turn's inbox hold an Ask message from the human? humanRequests leaves those out: they're never planned. */
function hasQuestion(prompt: string): boolean {
  return /(^|\n)From human \(Ask mode[^\n]*\):\n/.test(prompt);
}

const STARTERS = ["On it!", "Okay, let's do this.", "Starting now.", "Right, let me take a look."];

/** A pretend plan limit that resets in half a minute. */
async function* rateLimited(now: number): AsyncGenerator<AgentEvent> {
  yield { type: "error", message: "You've hit a (pretend) rate limit", rateLimit: { resetsAt: now + 30_000 } };
}

export class ScriptedRuntime implements AgentRuntime {
  readonly name = "scripted";
  /** The script for every task the lead has created, by title. */
  private scripts = new Map<string, DemoTask>();
  /** Messages delivered mid-turn, by agent, waiting for the next step to pick them up. */
  private mail = new Map<string, { id: string; from: string }[]>();
  /** The agent whose turn each running script belongs to, so say() and call() can check its mail. */
  private current = new WeakMap<AbortSignal, string>();

  constructor(private readonly options: ScriptedOptions) {}

  /** How many compactions each agent's next turn reports. */
  private compactions = new Map<string, number>();

  /** Makes the agent's next turn report a compacted context, as Claude Code's compact_boundary does. */
  compactNext(agentId: string, times = 1) {
    this.compactions.set(agentId, times);
  }

  runTurn(request: TurnRequest): AsyncIterable<AgentEvent> {
    const role = request.agent.role;
    // Type "simulate a rate limit" to the lead to watch it wait one out.
    if (role === "lead" && humanRequests(request.prompt).some((r) => /^simulate a rate limit$/i.test(r))) return this.tracked(request, rateLimited((this.options.now ?? Date.now)()));
    const turn =
      role === "lead"
        ? this.leadTurn(request)
        : role === "qa"
          ? this.qaTurn(request)
          : isAuditor(role)
            ? this.auditorTurn(request)
            : this.workerTurn(request);
    return this.tracked(request, turn);
  }

  /** Like a real agent: a message that arrives mid-turn is picked up after the current step. */
  deliver(agentId: string, messageId: string, text: string): boolean {
    const box = this.mail.get(agentId);
    if (!box) return false;
    const from = /^Message from (.+?) while you were working/.exec(text)?.[1] ?? "someone";
    // The script only chats back mid-turn. Cubicle's notices hand over work (a task to
    // test, review feedback to fix, a merged PR): they wait for a turn of their own, so nothing is dropped.
    if (from === "Cubicle") return false;
    box.push({ id: messageId, from });
    return true;
  }

  private async *tracked(request: TurnRequest, turn: AsyncGenerator<AgentEvent>): AsyncGenerator<AgentEvent> {
    this.mail.set(request.agent.id, []);
    this.current.set(request.signal, request.agent.id);
    const compactions = this.compactions.get(request.agent.id) ?? 0;
    this.compactions.delete(request.agent.id);
    try {
      for (let i = 0; i < compactions; i++) yield { type: "compaction" };
      yield* turn;
      yield* this.checkMail(request.signal); // anything that arrived during the last step
      // A made-up but steady figure, so the demo shows context filling up. After the turn, once its session is known.
      const used = Math.min(160_000, 24_000 + request.agent.turns * 12_000);
      yield { type: "context", used, model: "demo" };
      yield { type: "context_window", model: "demo", window: 200_000 };
    } finally {
      this.mail.delete(request.agent.id);
    }
  }

  private async *checkMail(signal: AbortSignal): AsyncGenerator<AgentEvent> {
    const agentId = this.current.get(signal);
    const box = agentId ? this.mail.get(agentId) : undefined;
    while (box && box.length > 0) {
      const { id, from } = box.shift()!;
      yield { type: "seen", messageId: id };
      yield { type: "text", text: from === "human" ? "Got your message. Noted, carrying on!" : `Thanks, ${from}. Noted.` };
    }
  }

  private async pause(signal: AbortSignal, steps = 1) {
    const ms = (this.options.stepMs ?? 900) * steps;
    if (ms <= 0) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  /** Emits a tool event, waits, then runs the tool. Refusals become tool_error events. */
  private async *call(
    signal: AbortSignal,
    name: string,
    input: Record<string, unknown>,
    run?: () => unknown,
  ): AsyncGenerator<AgentEvent, boolean> {
    yield { type: "tool", name, summary: summarizeTool(name, input) };
    await this.pause(signal);
    yield* this.checkMail(signal);
    if (!run) return true;
    try {
      await run();
      return true;
    } catch (error) {
      if (error instanceof ToolError) {
        yield { type: "tool_error", name, message: error.message };
        return false;
      }
      throw error;
    }
  }

  /** Loads a skill the way a real agent does before it starts: the agent's first, unless a more fitting one is named. */
  private async *useSkill(signal: AbortSignal, on: boolean | undefined, agent: Pick<Agent, "role" | "skill">, skill?: AgentSkill): AsyncGenerator<AgentEvent> {
    if (on === false) return; // skills are off for this team: agents work from their briefs
    const name = skill ?? skillsFor(agent)[0];
    if (name) yield* this.call(signal, "Skill", { skill: packSkillId(name) });
  }

  private async *say(signal: AbortSignal, text: string): AsyncGenerator<AgentEvent> {
    yield { type: "text", text };
    await this.pause(signal);
    yield* this.checkMail(signal);
  }

  private session(agent: Agent): AgentEvent {
    return { type: "session", sessionId: agent.sessionId ?? `demo-${agent.name.toLowerCase()}` };
  }

  // ---- lead ----

  private async *leadTurn({ agent, prompt, signal, skills }: TurnRequest): AsyncGenerator<AgentEvent> {
    const { store } = this.options;
    const tools = this.options.tools();
    yield this.session(agent);
    yield { type: "thinking" };
    await this.pause(signal);

    if (hasQuestion(prompt)) {
      const open = store.tasks().filter((t) => t.status !== "done").length;
      const board = open === 0 ? "the board is empty" : `${open} ${open === 1 ? "task is" : "tasks are"} open on the board`;
      const text = `Just answering, nothing planned: ${board}. Send it in Build mode if you want it built.`;
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () => tools.sendMessage(agent.id, { to: "human", text }));
      if (store.agent(agent.id)?.askOnly) {
        yield { type: "done", costUsd: COST_PER_TURN / 3, summary: "Answered a question." };
        return;
      }
    }

    // Replies to the plan card come from the human too, but they aren't new requests.
    const planReply = /^The human (started your plan|wants changes before the plan starts)/;
    const requests = humanRequests(prompt).filter((r) => !isSmallTalk(r) && !planReply.test(r));
    const request = requests.at(-1);

    // While a plan waits for the human, what they say is about that plan (often the change they
    // were asked for after Keep planning): a change, not a new request that would add to it.
    const planned = store.tasks().filter((t) => t.awaitingApproval && t.status !== "done");
    const typed = /The human wants changes before the plan starts\. They said: (.*)/.exec(prompt)?.[1]?.trim();
    const said = planned.length > 0 ? (request ?? typed) : undefined;
    const drop = said ? taskToDrop(said, planned) : null;
    if (drop || (planned.length > 0 && request)) {
      let reply = `Noted: "${said}". The plan is adjusted; have another look in Needs you.`;
      if (drop) {
        const dropped = yield* this.call(signal, "mcp__cubicle__drop_task", { taskId: drop.id }, () => tools.dropTask(agent.id, { taskId: drop.id }));
        const left = planned.length - 1;
        if (dropped) {
          reply = left > 0 ? `Done: "${drop.title}" is out of the plan. Have another look in Needs you.` : `Done: "${drop.title}" is out, and that was the whole plan. Tell me what to build instead.`;
        }
      }
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () => tools.sendMessage(agent.id, { to: "human", text: reply }));
      yield { type: "done", costUsd: COST_PER_TURN / 2, summary: drop ? `Dropped "${drop.title}" from the plan.` : "Revised the plan." };
      return;
    }

    if (request) {
      const issue = issueFrom(request);
      const plan = issue ? issuePlan(issue) : planFor(request);
      const open = new Set(store.tasks().filter((t) => t.status !== "done").map((t) => t.title.toLowerCase()));
      const fresh = plan.tasks.filter((t) => !open.has(t.title.toLowerCase()));

      if (fresh.length === 0) {
        yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
          tools.sendMessage(agent.id, { to: "human", text: `Patience! We're already on ${plan.topic}. Each piece will arrive as a PR.` }),
        );
        yield { type: "done", costUsd: COST_PER_TURN / 2, summary: "Already planned." };
        return;
      }

      yield* this.say(signal, "Mwahaha… let me inspect the lair. I mean, the repo.");
      yield* this.useSkill(signal, skills, agent, "planning-and-task-breakdown");
      yield* this.call(signal, "Glob", { pattern: "src/**/*" });
      for (const file of plan.reads) yield* this.call(signal, "Read", { file_path: file });
      yield* this.say(signal, `Excellent. ${plan.intro}`);

      const ticket = tools.openTicket();
      const one = fresh.length === 1;
      const shape = ticket
        ? `${one ? "part" : "parts"}, built at the same time and shipped as one PR on ${ticket.branch}`
        : one
          ? "task, one PR"
          : "tasks, one PR each";
      for (const task of fresh) {
        this.scripts.set(task.title, task);
        yield* this.call(signal, "mcp__cubicle__create_task", { title: task.title }, () =>
          tools.createTask(agent.id, { title: task.title, description: task.description, ...specFor(task), ...(issue && !ticket ? { issue: issue.number } : {}) }),
        );
      }
      if (store.tasks().some((t) => t.awaitingApproval)) {
        // The human starts the plan from its card in Needs you; Cubicle shows it after this turn.
        yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
          tools.sendMessage(agent.id, {
            to: "human",
            text: `Plan: ${fresh.length} ${shape}, for ${plan.topic}. It's in Needs you: click Start and I'll hand ${one ? "it" : "them"} out.`,
          }),
        );
        yield { type: "done", costUsd: COST_PER_TURN, summary: `Planned ${fresh.length} tasks for ${plan.topic}; waiting for the go-ahead.` };
        return;
      }
      const assigned = yield* this.assignFree(agent, signal);
      const backlog = store.assignable().length;
      const who = assigned.map(([w, t]) => `${w} has "${t}".`).join(" ");
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
        tools.sendMessage(agent.id, {
          to: "human",
          text: `Plan: ${fresh.length} ${shape}, for ${plan.topic}. ${who}${backlog ? ` ${backlog} more ${backlog === 1 ? "waits" : "wait"} in the backlog for whoever frees up first.` : ""}`,
        }),
      );
      yield { type: "done", costUsd: COST_PER_TURN, summary: `Planned ${fresh.length} tasks for ${plan.topic}.` };
      return;
    }

    // Checked before a change request: if both are in the inbox, the plan started after the change was asked for.
    if (/The human started your plan/.test(prompt) && store.assignable().length > 0) {
      const assigned = yield* this.assignFree(agent, signal);
      const backlog = store.assignable().length;
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
        tools.sendMessage(agent.id, {
          to: "human",
          text: `Off we go. ${assigned.map(([w, t]) => `${w} has "${t}".`).join(" ")}${backlog ? ` ${backlog} more ${backlog === 1 ? "waits" : "wait"} for whoever frees up first.` : ""}`,
        }),
      );
      yield { type: "done", costUsd: COST_PER_TURN, summary: "Started the plan." };
      return;
    }

    const changes = /The human wants changes before the plan starts\.(?: They said: (.*))?/.exec(prompt);
    if (changes) {
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
        tools.sendMessage(agent.id, {
          to: "human",
          text: changes[1] ? `Noted: "${changes[1].trim()}". The plan is adjusted; have another look in Needs you.` : "Tell me what to change, and I'll redraw the plan.",
        }),
      );
      yield { type: "done", costUsd: COST_PER_TURN / 2, summary: "Revised the plan." };
      return;
    }

    if (store.assignable().length > 0 && store.workers().some((w) => !w.taskId)) {
      yield* this.say(signal, "Ah, a free minion. Here's your next mission.");
      yield* this.assignFree(agent, signal);
      yield { type: "done", costUsd: COST_PER_TURN, summary: "Assigned the next task." };
      return;
    }

    const open = store.tasks().filter((t) => t.status !== "done");
    if (open.length > 0 && open.every((t) => t.status === "review") && /opened|passed its checks/i.test(prompt)) {
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
        tools.sendMessage(agent.id, {
          to: "human",
          text:
            open.length === 1
              ? "The open task is in review. Its PR has a description and test notes. Merge it, and my plan is complete. Mwahaha!"
              : `All ${open.length} open tasks are in review. Each PR has a description and test notes. Merge them, and my plan is complete. Mwahaha!`,
        }),
      );
      yield { type: "done", costUsd: COST_PER_TURN, summary: "Everything is in review." };
      return;
    }

    if (/merged/i.test(prompt)) {
      yield* this.say(signal, "Merged. All according to plan. Mwahaha!");
      yield { type: "done", costUsd: COST_PER_TURN / 3, summary: null };
      return;
    }

    if (humanRequests(prompt).length > 0) {
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
        tools.sendMessage(agent.id, { to: "human", text: "At your service. Name the next scheme and I'll plan it." }),
      );
    }
    yield { type: "done", costUsd: COST_PER_TURN / 3, summary: null };
  }

  /** Gives backlog tasks to free workers, briefing each one. Returns [worker, title] pairs. */
  private async *assignFree(lead: Agent, signal: AbortSignal): AsyncGenerator<AgentEvent, [string, string][]> {
    const { store } = this.options;
    const tools = this.options.tools();
    const assigned: [string, string][] = [];
    for (const worker of store.workers()) {
      if (worker.taskId) continue;
      const next = pickTaskFor(worker.skill, store.assignable());
      if (!next) break;
      const ok = yield* this.call(signal, "mcp__cubicle__assign_task", { taskId: next.id }, () =>
        tools.assignTask(lead.id, { taskId: next.id, workerName: worker.name }),
      );
      if (!ok) continue;
      assigned.push([worker.name, next.title]);
      yield* this.call(signal, "mcp__cubicle__send_message", { to: worker.name }, () =>
        tools.sendMessage(lead.id, {
          to: worker.name,
          text: `${worker.name}, your mission: "${next.title}". Small steps, real tests. Report back!`,
        }),
      );
    }
    return assigned;
  }

  // ---- workers ----

  private scriptFor(task: Task): DemoTask {
    const known = this.scripts.get(task.title) ?? POLISH_STORE_TASKS.find((t) => t.title === task.title);
    if (known) return known;
    // A task from before a restart: improvise a small script.
    const slug = task.branch?.replace(/^feat\//, "") ?? "change";
    return { title: task.title, description: task.description, files: [`src/${slug}.ts`, `src/${slug}.test.ts`], test: "npm test", commit: task.title };
  }

  private questionState(agent: Agent, question: string): "unasked" | "waiting" | "answered" {
    const item = this.options.store.snapshot().actionItems.find((i) => i.agentId === agent.id && i.question === question);
    return !item ? "unasked" : item.answer === null ? "waiting" : "answered";
  }

  private async *workerTurn({ agent, prompt, signal, skills }: TurnRequest): AsyncGenerator<AgentEvent> {
    const { store, workspace } = this.options;
    const tools = this.options.tools();
    yield this.session(agent);
    yield { type: "thinking" };
    await this.pause(signal);

    const task = agent.taskId ? store.task(agent.taskId) : undefined;
    if (!task) {
      yield* this.say(signal, "Got it. I'm free whenever the next task comes in.");
      yield { type: "done", costUsd: COST_PER_TURN / 3, summary: null };
      return;
    }
    const script = this.scriptFor(task);
    if (/Review feedback on/.test(prompt)) {
      yield* this.addressReview(agent, task, script, signal);
      return;
    }
    const asked = /\((Review|Security|Accessibility|Performance)\) asked for changes to/;
    if (/CI is failing on|has merge conflicts with|had merge conflicts with|\(QA\) found problems with/.test(prompt) || asked.test(prompt)) {
      const kind = /conflict/.test(prompt) ? "conflicts" : /\(QA\) found problems/.test(prompt) ? "qa" : asked.test(prompt) ? "review" : "ci";
      yield* this.fixPullRequest(agent, task, script, kind, signal);
      return;
    }
    const question = script.question ? this.questionState(agent, script.question) : "answered";

    if (question === "waiting") {
      yield* this.say(signal, "Still waiting on an answer before I go on.");
      yield { type: "done", costUsd: COST_PER_TURN / 3, summary: null };
      return;
    }

    if (task.status === "assigned") {
      yield* this.say(signal, STARTERS[(agent.turns + task.title.length) % STARTERS.length]!);
      yield* this.call(signal, "mcp__cubicle__get_my_task", {}, () => tools.getMyTask(agent.id));
      // The skills the lead picked for this task that this builder has, as a real builder is told; else its first.
      const picked = (task.spec?.skills ?? []).filter((s) => skillsFor(agent).includes(s));
      if (picked.length === 0) yield* this.useSkill(signal, skills, agent);
      for (const skill of picked) yield* this.useSkill(signal, skills, agent, skill);
      yield* this.call(signal, "mcp__cubicle__update_task", {}, () =>
        tools.updateTask(agent.id, { status: "in_progress", note: "Reading the code" }),
      );
      for (const file of script.files.slice(0, -1)) yield* this.call(signal, "Read", { file_path: file });

      if (script.question && question === "unasked") {
        yield* this.say(signal, "The task leaves one decision open, and it changes the result. I'll ask.");
        yield* this.call(signal, "mcp__cubicle__ask_human", {}, () => tools.askHuman(agent.id, { question: script.question!, ...(choicesFor(script.question!) ? { options: choicesFor(script.question!) } : {}) }));
        yield { type: "done", costUsd: COST_PER_TURN, summary: "Waiting for an answer." };
        return;
      }
    } else if (script.question) {
      yield* this.say(signal, "Thanks for the answer! Back to it.");
    }

    yield* this.build(agent, script, signal);
    workspace.commit(task.branch!, script.commit);
    yield* this.call(signal, "Bash", { description: `git commit -m "${script.commit}"` });
    yield* this.call(signal, "mcp__cubicle__open_pull_request", {}, () =>
      tools.openPullRequest(agent.id, {
        title: script.commit,
        body: `## What\n${task.description.split("\n")[0]}`,
        ...this.handoff(store.task(task.id) ?? task, script),
      }),
    );
    yield* this.say(signal, "PR's up. Taking it to the review table.");
    yield { type: "done", costUsd: COST_PER_TURN * 2, summary: `Opened a pull request for "${task.title}".` };
  }

  /** Review feedback came back: fix it, reply, and update the same PR. */
  private async *addressReview(agent: Agent, task: Task, script: DemoTask, signal: AbortSignal): AsyncGenerator<AgentEvent> {
    const tools = this.options.tools();
    const testFile = script.files.at(-1) ?? "src/app.test.ts";
    yield* this.say(signal, "Review feedback! Good catch. Fixing it now.");
    yield* this.call(signal, "Read", { file_path: testFile });
    yield* this.call(signal, "Edit", { file_path: testFile });
    yield* this.call(signal, "Bash", { description: script.test });
    await this.pause(signal);
    yield* this.say(signal, "Added the test. Everything passes.");
    this.options.workspace.commit(task.branch!, "Add a test for the empty case");
    yield* this.call(signal, "Bash", { description: 'git commit -m "Add a test for the empty case"' });
    // A local branch has no pull request to reply on.
    if (/\/pull\/\d+/.test(task.prUrl ?? "")) {
      yield* this.call(signal, "mcp__cubicle__reply_to_review", {}, () =>
        tools.replyToReview(agent.id, { text: "Thanks! Added a test for the empty case; all tests pass." }),
      );
    }
    yield* this.call(signal, "mcp__cubicle__open_pull_request", {}, () =>
      tools.openPullRequest(agent.id, { title: script.commit, body: "Updated after review.", ...this.handoff(task, script) }),
    );
    yield { type: "done", costUsd: COST_PER_TURN, summary: `Addressed review feedback on "${task.title}".` };
  }

  /** CI failed or the PR conflicts: fix it locally, commit, push again. */
  private async *fixPullRequest(
    agent: Agent,
    task: Task,
    script: DemoTask,
    kind: "ci" | "conflicts" | "qa" | "review",
    signal: AbortSignal,
  ): AsyncGenerator<AgentEvent> {
    const tools = this.options.tools();
    const file = script.files[0] ?? "src/app.ts";
    const message =
      kind === "ci" ? "Fix the failing check" : kind === "qa" ? "Fix the case QA found" : kind === "review" ? "Make the changes the review asked for" : "Resolve merge conflicts";
    yield* this.say(
      signal,
      kind === "ci"
        ? "CI's red. Let me reproduce it locally."
        : kind === "qa"
          ? "Good catch from QA. Fixing it, and leaving their test alone."
          : kind === "review"
            ? "Fair point from the review. Tightening it up."
            : "Conflicts with main. Untangling them now.",
    );
    yield* this.call(signal, "Read", { file_path: file });
    yield* this.call(signal, "Edit", { file_path: file });
    yield* this.call(signal, "Bash", { description: script.test });
    await this.pause(signal);
    this.options.workspace.commit(task.branch!, message, kind === "qa" ? [file] : []);
    yield* this.call(signal, "Bash", { description: `git commit -m "${message}"` });
    yield* this.call(signal, "mcp__cubicle__open_pull_request", {}, () =>
      tools.openPullRequest(agent.id, { title: script.commit, body: `${message}.`, ...this.handoff(task, script) }),
    );
    yield { type: "done", costUsd: COST_PER_TURN, summary: `${message} on "${task.title}".` };
  }

  /** The build-done handoff: how it was tested, and evidence for every acceptance criterion. */
  private handoff(task: Task, script: DemoTask) {
    return { tested: { commands: [script.test] }, criteria: criteriaFor(script, task.spec?.acceptance ?? []) };
  }

  // ---- QA ----

  /** Tasks the demo's QA has already found its bug in (so the fix passes). */
  private qaFound = new Set<string>();

  /** The demo's QA tester: writes edge-case tests from the spec, runs them, and reports. */
  private async *qaTurn({ agent, signal, skills }: TurnRequest): AsyncGenerator<AgentEvent> {
    const { store, workspace } = this.options;
    const tools = this.options.tools();
    yield this.session(agent);
    const task = agent.taskId ? store.task(agent.taskId) : undefined;
    if (!task?.branch) {
      yield* this.say(signal, "Nothing to test right now. Send me a build!");
      yield { type: "done", costUsd: COST_PER_TURN / 3, summary: null };
      return;
    }
    const script = this.scriptFor(task);
    const builderTest = script.files.at(-1) ?? "src/app.test.ts";
    const qaTest = builderTest.replace(/(\.test|\.spec)?(\.[jt]sx?)$/, ".edge.test$2");
    yield* this.call(signal, "mcp__cubicle__get_my_task", {});
    yield* this.useSkill(signal, skills, agent, "test-engineering");
    yield* this.say(signal, "Testing it against the spec, edge cases first. Not the happy path.");
    for (const file of script.files.slice(0, -1)) yield* this.call(signal, "Read", { file_path: file });
    yield* this.call(signal, "Write", { file_path: qaTest });
    yield* this.call(signal, "Bash", { description: script.test });
    await this.pause(signal);
    workspace.commit(task.branch, `Add edge-case tests for ${task.title.toLowerCase()}`, [qaTest]);
    yield* this.call(signal, "Bash", { description: 'git commit -m "Add edge-case tests"' });

    const bug = script.qaFinds && !this.qaFound.has(task.id) ? script.qaFinds : null;
    if (bug) {
      this.qaFound.add(task.id);
      // What the real run shows: Cubicle runs the tests itself after the report.
      workspace.nextRuns.set(agent.name, { exitCode: 1, output: `✗ ${bug.test}\n  ${bug.reason}\n\nTests  1 failed | 11 passed (12)` });
      yield* this.say(signal, `Found one: ${bug.reason}`);
      yield* this.call(signal, "mcp__cubicle__report_tests", {}, async () => {
        const reply = await tools.reportTests(agent.id, { result: "fail", testsAdded: [qaTest], notes: "Edge cases from the spec.", failures: [bug] });
        await tools.whenTestsDone(); // the demo's run is instant: the pretend QA waits so its turn ends after the verdict
        return reply;
      });
    } else {
      yield* this.say(signal, "Every case in the spec holds up. Passing it on.");
      yield* this.call(signal, "mcp__cubicle__report_tests", {}, async () => {
        const reply = await tools.reportTests(agent.id, { result: "pass", testsAdded: [qaTest], notes: "Covered every acceptance criterion and edge case." });
        await tools.whenTestsDone();
        return reply;
      });
    }
    yield { type: "done", costUsd: COST_PER_TURN, summary: `Tested "${task.title}".` };
  }

  // ---- Review and audits ----

  /** What each demo reviewer or auditor says, and what they find when they approve. */
  private static AUDIT_LINES: Record<AuditGate, { start: string; approve: string }> = {
    review: { start: "Spec first, then the tests, then the code.", approve: "Reads well and matches the spec. Approving, with one small note." },
    security: { start: "Starting where untrusted input comes in.", approve: "Followed every input to where it's used: checked and escaped. No holes here. Approving." },
    accessibility: { start: "Tabbing through it, then reading the labels.", approve: "Keyboard, labels and contrast all hold up. Approving." },
    performance: { start: "Looking for anything that loads or renders more than it needs to.", approve: "No new requests, no heavy re-renders. Approving." },
  };

  /** Checks the demo's reviewer or an auditor has already asked to change (so the fix is approved). */
  private asked = new Set<string>();

  /** The demo's reviewer and auditors: read the spec and the code, and approve or ask for changes. */
  private async *auditorTurn({ agent, signal, skills }: TurnRequest): AsyncGenerator<AgentEvent> {
    const { store } = this.options;
    const tools = this.options.tools();
    yield this.session(agent);
    const gate = checker(agent.role as AuditorRole).gate as AuditGate;
    const task = agent.taskId ? store.task(agent.taskId) : undefined;
    if (!task?.branch) {
      yield* this.say(signal, "Nothing to look at right now.");
      yield { type: "done", costUsd: COST_PER_TURN / 3, summary: null };
      return;
    }
    const script = this.scriptFor(task);
    const lines = ScriptedRuntime.AUDIT_LINES[gate];
    yield* this.call(signal, "mcp__cubicle__get_my_task", {}, () => tools.getMyTask(agent.id));
    yield* this.useSkill(signal, skills, agent);
    yield* this.say(signal, lines.start);
    for (const file of [...script.files].reverse()) yield* this.call(signal, "Read", { file_path: file });
    await this.pause(signal);
    const code = script.files[0] ?? "src/app.ts";
    const key = `${task.id}:${gate}`;
    const ask = script.auditFinds?.[gate] && !this.asked.has(key) ? script.auditFinds[gate] : null;
    const axis = gate === "review" ? "correctness" : gate;
    if (ask) {
      this.asked.add(key);
      yield* this.say(signal, `One thing has to change: ${ask.issue}`);
      yield* this.call(signal, "mcp__cubicle__submit_review", {}, () =>
        tools.submitReview(agent.id, {
          taskId: task.id,
          verdict: "request_changes",
          summary: gate === "review" ? "Good coverage, but one test can't fail when it should." : "Close: one thing blocks people from using it.",
          findings: [{ severity: "required", axis, ...ask }],
          doneWell: [gate === "review" ? "Covers the free-shipping boundary at exactly $50." : "Small, focused change that follows the spec."],
        }),
      );
    } else {
      yield* this.say(signal, lines.approve);
      yield* this.call(signal, "mcp__cubicle__submit_review", {}, () =>
        tools.submitReview(agent.id, {
          taskId: task.id,
          verdict: "approve",
          summary: `Does what "${task.title}" asks, with tests for the edge cases.`,
          findings:
            gate === "review"
              ? [{ severity: "nit", axis: "readability", file: code, issue: "One name could say more about what it holds.", fix: "Rename it when you next touch this file." }]
              : [],
          doneWell: ["Small and focused: it does what the spec asks and no more."],
        }),
      );
    }
    yield { type: "done", costUsd: COST_PER_TURN, summary: `Checked "${task.title}".` };
  }

  private async *build(agent: Agent, script: DemoTask, signal: AbortSignal): AsyncGenerator<AgentEvent> {
    const edits = script.files.length - 1;
    yield* this.say(signal, `Plan: change ${edits} ${edits === 1 ? "file" : "files"} and add tests.`);
    yield* this.call(signal, "TodoWrite", {});
    for (const file of script.files) {
      yield* this.call(signal, "Edit", { file_path: file });
      await this.pause(signal);
    }
    yield* this.call(signal, "Bash", { description: script.test });
    await this.pause(signal, 2);
    yield* this.say(signal, "All tests pass.");
    yield* this.call(signal, "mcp__cubicle__update_task", {}, () =>
      this.options.tools().updateTask(agent.id, { status: "in_progress", note: "Tests pass, opening a PR" }),
    );
  }
}
