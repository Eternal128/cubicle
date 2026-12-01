// The behaviour behind every tool an agent can call, and every action the
// human takes in the UI. The MCP server is a thin wrapper around this class,
// and the scripted demo calls it directly, so both go through the same checks.
//
// Every refusal is a ToolError with a sentence the model can act on.
import { skillTitle } from "../../shared/skills.js";
import { branchForTask, isValidBranch } from "../../shared/names.js";
import type { Agent, Task } from "../../shared/types.js";
import type { Workspace } from "../workspace/types.js";
import { findAiAttribution } from "../workspace/trailers.js";
import { assignmentNotice } from "./prompts.js";
import { checksNotice, conflictsNotice, newProblems, samePr, withReadiness } from "./pr-health.js";
import { CUBICLE_MARKER, feedbackNotice, newFeedback } from "./review.js";
import type { Store } from "./store.js";
import { isActive, label, transition } from "./tasks.js";

export class ToolError extends Error {}

function prSummary(pr: NonNullable<Task["pr"]>): string {
  if (pr.ready) return "ready to merge";
  const parts = [pr.conflicts ? "merge conflicts" : null, pr.checks === "failing" ? "CI failing" : pr.checks === "pending" ? "CI running" : null, pr.review === "changes_requested" ? "changes requested" : pr.review === "pending" ? "awaiting review" : null];
  return parts.filter(Boolean).join(", ") || "open";
}

/** Delivers a message to an agent's inbox and wakes it up. */
export type Notify = (agentId: string, from: string, text: string, messageId?: string) => void;

export class ToolHost {
  constructor(
    private readonly store: Store,
    private readonly workspace: Workspace,
    private readonly notify: Notify,
  ) {}

  // ---- helpers ----

  private agent(agentId: string): Agent {
    const agent = this.store.agent(agentId);
    if (!agent) throw new ToolError(`Unknown agent ${agentId}.`);
    return agent;
  }

  private requireRole(agent: Agent, role: Agent["role"]) {
    if (agent.role !== role) throw new ToolError(`Only the ${role} can do that.`);
  }

  private findAgentByName(name: string): Agent | undefined {
    const wanted = name.trim().toLowerCase();
    return this.store.agents().find((a) => a.name.toLowerCase() === wanted || a.id === name);
  }

  private task(taskId: string): Task {
    const task = this.store.task(taskId.trim());
    if (!task) throw new ToolError(`No task ${taskId}. Use list_tasks to see the ids.`);
    return task;
  }

  private moveTask(task: Task, to: Task["status"], patch: Partial<Task> = {}) {
    try {
      transition(task, to);
    } catch (error) {
      throw new ToolError((error as Error).message);
    }
    this.store.updateTask(task.id, { ...patch, status: to });
  }

  private currentTask(agent: Agent): Task {
    if (!agent.taskId) throw new ToolError("You don't have a task. Wait for the lead to assign one.");
    return this.task(agent.taskId);
  }

  // ---- everyone ----

  listTasks(): string {
    const tasks = this.store.tasks();
    if (tasks.length === 0) return "The board is empty.";
    const name = (id: string | null) => (id ? (this.store.agent(id)?.name ?? id) : "nobody");
    const workers = this.store
      .workers()
      .map((w) => `${w.name} (${skillTitle(w.skill)}): ${w.taskId ? `on ${w.taskId}` : "free"}`)
      .join(", ");
    return [
      ...tasks.map(
        (t) =>
          `- ${t.id} [${label(t.status)}] "${t.title}" (assignee: ${name(t.assigneeId)}${t.prUrl ? `, PR: ${t.prUrl}` : ""}${t.pr ? `, ${prSummary(t.pr)}` : ""}${t.note ? `, note: ${t.note}` : ""}${this.blockers(t).length > 0 ? `, waits for: ${this.blockers(t).map((b) => b.id).join(", ")}` : ""})`,
      ),
      "",
      `Workers: ${workers}`,
    ].join("\n");
  }

  sendMessage(agentId: string, input: { to: string; text: string }): string {
    const from = this.agent(agentId);
    if (input.to.trim().toLowerCase() === "human") {
      this.store.addMessage(from.id, "human", input.text);
      return "Sent to the human.";
    }
    const to = this.findAgentByName(input.to);
    if (!to) throw new ToolError(`No one called "${input.to}". Team: ${this.store.agents().map((a) => a.name).join(", ")}, or "human".`);
    if (to.id === from.id) throw new ToolError("That's you.");
    const message = this.store.addMessage(from.id, to.id, input.text);
    this.notify(to.id, from.name, input.text, message.id);
    return `Sent to ${to.name}.`;
  }

  askHuman(agentId: string, input: { question: string }): string {
    const agent = this.agent(agentId);
    this.store.addActionItem(agent.id, input.question);
    return "Asked. The answer will arrive in a later turn. End your turn now unless you have other work you can do without it.";
  }

  // ---- lead ----

  createTask(agentId: string, input: { title: string; description: string; dependsOn?: string[] }): string {
    this.requireRole(this.agent(agentId), "lead");
    const duplicate = this.store.tasks().find((t) => t.status !== "done" && t.title.toLowerCase() === input.title.toLowerCase());
    if (duplicate) throw new ToolError(`There's already an open task "${duplicate.title}" (${duplicate.id}).`);
    const deps = this.checkDeps(input.dependsOn ?? []);
    const task = this.store.addTask(input.title, input.description, deps);
    const waits = deps.length > 0 ? ` It waits for ${deps.join(", ")} to be merged before it can be assigned.` : "";
    return `Created ${task.id}: "${task.title}". It's in the backlog; assign it with assign_task.${waits}`;
  }

  /** The lead rewrites a task that nobody has started. */
  editTask(agentId: string, input: { taskId: string; title?: string; description?: string; dependsOn?: string[] }): string {
    this.requireRole(this.agent(agentId), "lead");
    const task = this.task(input.taskId);
    if (task.status !== "backlog") throw new ToolError(`${task.id} is ${label(task.status)}; only backlog tasks can be edited. Send the worker a message instead.`);
    const deps = input.dependsOn ? this.checkDeps(input.dependsOn, task.id) : task.dependsOn;
    this.store.updateTask(task.id, {
      ...(input.title ? { title: input.title } : {}),
      ...(input.description ? { description: input.description } : {}),
      dependsOn: deps && deps.length > 0 ? deps : undefined,
    });
    return `Updated ${task.id}.`;
  }

  private checkDeps(ids: string[], self?: string): string[] {
    const deps = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
    for (const id of deps) {
      if (id === self) throw new ToolError("A task can't wait for itself.");
      const dep = this.store.task(id);
      if (!dep) throw new ToolError(`No task ${id} to wait for. Use list_tasks to see the ids.`);
      if (self && dep.dependsOn?.includes(self)) throw new ToolError(`${id} already waits for ${self}; they can't wait for each other.`);
    }
    return deps;
  }

  /** Tasks this one waits for that aren't done yet. */
  private blockers(task: Task): Task[] {
    return (task.dependsOn ?? []).flatMap((id) => {
      const dep = this.store.task(id);
      return dep && dep.status !== "done" ? [dep] : [];
    });
  }

  async assignTask(agentId: string, input: { taskId: string; workerName: string }): Promise<string> {
    const lead = this.agent(agentId);
    this.requireRole(lead, "lead");
    const task = this.task(input.taskId);
    const worker = this.findAgentByName(input.workerName);
    if (!worker || worker.role !== "worker") {
      throw new ToolError(`No worker called "${input.workerName}". Workers: ${this.store.workers().map((w) => w.name).join(", ")}.`);
    }
    if (worker.taskId && worker.taskId !== task.id) {
      const current = this.store.task(worker.taskId);
      if (current && isActive(current.status)) {
        throw new ToolError(`${worker.name} is busy with ${current.id} ("${current.title}"). Pick a free worker, or wait.`);
      }
    }
    if (task.assigneeId && task.assigneeId !== worker.id && isActive(task.status)) {
      throw new ToolError(`Task ${task.id} is assigned to ${this.store.agent(task.assigneeId)?.name}.`);
    }
    const blockers = this.blockers(task);
    if (blockers.length > 0) {
      throw new ToolError(
        `${task.id} waits for ${blockers.map((b) => `${b.id} ("${b.title}", ${label(b.status)})`).join(" and ")} to be merged first. Assign something else for now; you'll be told when it's unblocked.`,
      );
    }

    const taken = this.store.tasks().flatMap((t) => (t.branch && t.id !== task.id ? [t.branch] : []));
    const branch = task.branch ?? branchForTask(task.title, taken);
    try {
      await this.workspace.createDesk(worker.name, branch);
    } catch (error) {
      throw new ToolError(`Couldn't set up ${worker.name}'s desk: ${(error as Error).message}`);
    }
    this.moveTask(task, "assigned", { assigneeId: worker.id, branch, note: null });
    this.store.updateAgent(worker.id, { taskId: task.id, branch });
    this.notify(worker.id, "Cubicle", assignmentNotice(task, branch));
    return `Assigned ${task.id} to ${worker.name} on ${branch}. They've been told.`;
  }

  // ---- worker ----

  getMyTask(agentId: string): string {
    const agent = this.agent(agentId);
    this.requireRole(agent, "worker");
    const task = this.currentTask(agent);
    return [
      `Task ${task.id}: "${task.title}" [${label(task.status)}]`,
      `Branch: ${task.branch}`,
      "",
      task.description,
    ].join("\n");
  }

  updateTask(agentId: string, input: { status: "in_progress"; note: string }): string {
    const agent = this.agent(agentId);
    this.requireRole(agent, "worker");
    const task = this.currentTask(agent);
    this.moveTask(task, input.status, { note: input.note });
    return `${task.id} is ${label(input.status)}.`;
  }

  async openPullRequest(agentId: string, input: { title: string; body: string }): Promise<string> {
    const agent = this.agent(agentId);
    this.requireRole(agent, "worker");
    const task = this.currentTask(agent);
    const branch = task.branch;
    if (!branch || !isValidBranch(branch)) {
      throw new ToolError(`Branch "${branch}" isn't feat/<name>. Ask the lead to reassign the task.`);
    }

    const commits = await this.workspace.branchCommits(branch);
    if (commits.length === 0) throw new ToolError(`There are no commits on ${branch} yet. Commit your work with git add and git commit first.`);
    const flagged = commits.flatMap(findAiAttribution);
    if (flagged.length > 0) {
      throw new ToolError(
        `Some commits have AI attribution lines (${[...new Set(flagged)].join("; ")}). Remove them (git commit --amend, or git rebase) and try again.`,
      );
    }
    const bodyFlags = findAiAttribution(input.body);
    if (bodyFlags.length > 0) throw new ToolError(`Remove the AI attribution line from the PR body: ${bodyFlags[0]}`);

    let pr;
    try {
      pr = await this.workspace.openPullRequest(branch, input.title, input.body);
    } catch (error) {
      throw new ToolError(`Couldn't open the pull request: ${(error as Error).message}`);
    }

    const where = !pr
      ? `branch ${branch} (no GitHub remote, ready for local review)`
      : pr.manual
        ? `branch ${branch} (pushed; gh isn't signed in, so open the PR here: ${pr.url})`
        : `PR ${pr.number ? `#${pr.number}` : pr.url}`;
    const note = !pr ? "Ready for review on the branch" : pr.manual ? "Branch pushed; open the PR from the link" : "Pull request open";
    this.moveTask(task, "review", { prUrl: pr?.url ?? null, note, pr: undefined }); // health is re-read for the new push
    this.store.updateAgent(agent.id, { taskId: null });
    const lead = this.store.lead();
    this.store.addMessage(agent.id, lead.id, `Opened ${where} for "${task.title}".`);
    this.notify(lead.id, agent.name, `I opened ${where} for ${task.id} "${task.title}". I'm free for the next task.`);
    return `Opened ${where}${pr ? `: ${pr.url}` : ""}. The task is in review and you're free.`;
  }

  /** A worker replies on its PR to the review feedback it got. */
  async replyToReview(agentId: string, input: { text: string }): Promise<string> {
    const agent = this.agent(agentId);
    this.requireRole(agent, "worker");
    // Their current task, or (after open_pull_request freed them) their latest PR.
    const task =
      (agent.taskId ? this.store.task(agent.taskId) : undefined) ??
      [...this.store.tasks()].filter((t) => t.assigneeId === agent.id && t.prUrl).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (!task?.prUrl || !/\/pull\/\d+/.test(task.prUrl)) throw new ToolError("You don't have an open pull request to reply on.");
    const flagged = findAiAttribution(input.text);
    if (flagged.length > 0) throw new ToolError(`Remove the AI attribution line from your reply: ${flagged[0]}`);
    try {
      await this.workspace.replyToPullRequest(task.prUrl, `${input.text.trim()}\n\n_${agent.name}, via Cubicle_ ${CUBICLE_MARKER}`);
    } catch (error) {
      throw new ToolError(`Couldn't post the reply: ${(error as Error).message}`);
    }
    return "Replied on the pull request.";
  }

  // ---- human (from the UI) ----

  humanMessage(text: string, toId?: string): void {
    const to = toId ? this.agent(toId) : this.store.lead();
    const message = this.store.addMessage("human", to.id, text);
    this.notify(to.id, "human", text, message.id);
  }

  /** The human asks a stuck or idle agent to carry on. */
  nudge(agentId: string): void {
    const agent = this.agent(agentId);
    const text = agent.taskId
      ? "Please carry on with your task from where you left off. If something is blocking you, say what with ask_human."
      : "Anything you need from me? If not, carry on.";
    const message = this.store.addMessage("human", agent.id, text);
    this.notify(agent.id, "human", text, message.id);
  }

  answer(itemId: string, answer: string): void {
    const item = this.store.answerActionItem(itemId, answer);
    this.notify(item.agentId, "human", `You asked: "${item.question}"\nAnswer: ${answer}`);
  }

  /** The human closes a question without answering it. */
  dismiss(itemId: string): void {
    const item = this.store.dismissActionItem(itemId);
    this.notify(
      item.agentId,
      "human",
      `You asked: "${item.question}"\nThe human dismissed this without answering. Go with your best judgment and say what you chose in your PR, or end your turn if you can't go on.`,
    );
  }

  /** The human marks a task done (after merging, or for local review). */
  async markDone(taskId: string): Promise<void> {
    const task = this.task(taskId);
    this.moveTask(task, "done", { note: "Done" });
    await this.releaseDesk(task);
  }

  /** When GitHub asked us to slow down, the time it's OK to ask again (0 = now). */
  githubPausedUntil(): number {
    return this.workspace.githubPausedUntil();
  }

  /** Moves review tasks forward when their PR was merged or closed on GitHub. */
  async syncPullRequests(): Promise<void> {
    if (this.workspace.githubPausedUntil() > Date.now()) return; // rate-limited: wait it out
    for (const task of this.store.tasksWithStatus("review")) {
      if (!task.prUrl) continue;
      const state = await this.workspace.pullRequestState(task.prUrl).catch(() => null);
      if (state === "merged") {
        this.moveTask(task, "done", { note: "Merged" });
        await this.releaseDesk(task);
        const lead = this.store.lead();
        const unblocked = this.store
          .tasksWithStatus("backlog")
          .filter((t) => t.dependsOn?.includes(task.id) && this.blockers(t).length === 0);
        const more = unblocked.length > 0 ? ` That unblocks ${unblocked.map((t) => `${t.id} "${t.title}"`).join(", ")}: assign it to a free worker.` : "";
        this.notify(lead.id, "Cubicle", `The PR for ${task.id} "${task.title}" was merged.${more}`);
      } else if (state === "closed") {
        this.moveTask(task, "assigned", { note: "PR closed without merging" });
        if (task.assigneeId) this.notify(this.store.lead().id, "Cubicle", `The PR for ${task.id} was closed without merging.`);
      } else if (state === "open") {
        await this.checkHealth(task);
        const now = this.store.task(task.id);
        if (now?.status === "review") await this.collectFeedback(now);
      }
    }
  }

  /**
   * The review-comment loop: new feedback on an open PR goes back to the
   * worker who wrote it, with the branch checked out and up to date. If they're
   * busy with another task, it waits (unhandled) until they're free.
   */
  private async collectFeedback(task: Task): Promise<void> {
    if (!task.prUrl || !/\/pull\/\d+/.test(task.prUrl)) return; // no real PR yet (local branch or manual link)
    const items = await this.workspace.pullRequestFeedback(task.prUrl).catch(() => null);
    if (!items) return;
    const { fresh, seen } = newFeedback(task, items);
    if (fresh.length === 0) {
      if (seen.length !== (task.reviewSeen ?? []).length) this.store.updateTask(task.id, { reviewSeen: seen });
      return;
    }

    const who = [...new Set(fresh.map((i) => i.author))].join(", ");
    await this.sendBack(task, {
      waiting: "Review feedback",
      note: `Addressing review feedback from ${who}`,
      patch: { reviewSeen: seen },
      notice: () => feedbackNotice(task, fresh),
      leadNote: (worker) => `Review feedback from ${who} on "${task.title}" went back to ${worker}.`,
    });
  }

  /**
   * Reads the PR's health (review, CI, conflicts), keeps it on the task for
   * the board, and sends new problems back to the author: failing CI once
   * per failure, and conflicts after merging the base branch into their desk.
   */
  private async checkHealth(task: Task): Promise<void> {
    if (!task.prUrl || !/\/pull\/\d+/.test(task.prUrl)) return;
    const health = await this.workspace.pullRequestHealth(task.prUrl).catch(() => null);
    if (!health) return;
    const now = withReadiness(health);
    const before = task.pr;
    if (!samePr(before, now)) this.store.updateTask(task.id, { pr: now });

    const problems = newProblems(before, now);
    if (problems.includes("conflicts")) {
      let conflicts: string[] = [];
      await this.sendBack(task, {
        waiting: "Merge conflicts",
        note: "Fixing merge conflicts",
        prepare: async (worker) => {
          conflicts = (await this.workspace.mergeBase(worker.name)).conflicts;
        },
        notice: () => conflictsNotice(task, conflicts, "the base branch"),
        leadNote: (worker) => `The PR for "${task.title}" conflicts with the base branch; ${worker} is fixing it.`,
      });
    } else if (problems.includes("checks")) {
      await this.sendBack(task, {
        waiting: "Failing CI",
        note: `Fixing CI: ${now.failing.join(", ") || "a check"}`,
        notice: () => checksNotice(task, now.failing),
        leadNote: (worker) => `CI failed on the PR for "${task.title}"; ${worker} is fixing it.`,
      });
    }
  }

  /**
   * Hands a task in review back to the worker who wrote it, with their branch
   * checked out and up to date. If they're busy with another task it waits,
   * and the next check tries again.
   */
  private async sendBack(
    task: Task,
    how: {
      waiting: string;
      note: string;
      patch?: Partial<Task>;
      prepare?: (worker: Agent) => Promise<void>;
      notice: () => string;
      leadNote: (workerName: string) => string;
    },
  ): Promise<boolean> {
    const worker = task.assigneeId ? this.store.agent(task.assigneeId) : undefined;
    if (!worker || !task.branch) return false;
    if (worker.taskId && worker.taskId !== task.id) {
      const note = `${how.waiting} waiting for ${worker.name}`;
      // Forget the health so the problem is seen as new (and sent) once they're free.
      this.store.updateTask(task.id, { note, pr: undefined });
      return false;
    }
    try {
      await this.workspace.createDesk(worker.name, task.branch);
      await how.prepare?.(worker);
    } catch (error) {
      this.store.log(worker.id, "error", `Couldn't set up the desk: ${(error as Error).message}`);
      return false;
    }
    this.moveTask(task, "in_progress", { ...how.patch, note: how.note });
    this.store.updateAgent(worker.id, { taskId: task.id, branch: task.branch });
    this.notify(worker.id, "Cubicle", how.notice());
    this.notify(this.store.lead().id, "Cubicle", how.leadNote(worker.name));
    return true;
  }

  private async releaseDesk(task: Task) {
    const worker = task.assigneeId ? this.store.agent(task.assigneeId) : undefined;
    if (!worker) return;
    if (worker.taskId === task.id) this.store.updateAgent(worker.id, { taskId: null });
    if (worker.branch === task.branch) {
      this.store.updateAgent(worker.id, { branch: null });
      await this.workspace.removeDesk(worker.name).catch(() => undefined);
    }
  }
}
