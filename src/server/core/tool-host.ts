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
import { CUBICLE_MARKER, feedbackNotice, newFeedback } from "./review.js";
import type { Store } from "./store.js";
import { isActive, label, transition } from "./tasks.js";

export class ToolError extends Error {}

/** Delivers a message to an agent's inbox and wakes it up. */
export type Notify = (agentId: string, from: string, text: string) => void;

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
          `- ${t.id} [${label(t.status)}] "${t.title}" (assignee: ${name(t.assigneeId)}${t.prUrl ? `, PR: ${t.prUrl}` : ""}${t.note ? `, note: ${t.note}` : ""})`,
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
    this.store.addMessage(from.id, to.id, input.text);
    this.notify(to.id, from.name, input.text);
    return `Sent to ${to.name}.`;
  }

  askHuman(agentId: string, input: { question: string }): string {
    const agent = this.agent(agentId);
    this.store.addActionItem(agent.id, input.question);
    return "Asked. The answer will arrive in a later turn. End your turn now unless you have other work you can do without it.";
  }

  // ---- lead ----

  createTask(agentId: string, input: { title: string; description: string }): string {
    this.requireRole(this.agent(agentId), "lead");
    const duplicate = this.store.tasks().find((t) => t.status !== "done" && t.title.toLowerCase() === input.title.toLowerCase());
    if (duplicate) throw new ToolError(`There's already an open task "${duplicate.title}" (${duplicate.id}).`);
    const task = this.store.addTask(input.title, input.description);
    return `Created ${task.id}: "${task.title}". It's in the backlog; assign it with assign_task.`;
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
    this.moveTask(task, "review", { prUrl: pr?.url ?? null, note });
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
    this.store.addMessage("human", to.id, text);
    this.notify(to.id, "human", text);
  }

  /** The human asks a stuck or idle agent to carry on. */
  nudge(agentId: string): void {
    const agent = this.agent(agentId);
    const text = agent.taskId
      ? "Please carry on with your task from where you left off. If something is blocking you, say what with ask_human."
      : "Anything you need from me? If not, carry on.";
    this.store.addMessage("human", agent.id, text);
    this.notify(agent.id, "human", text);
  }

  answer(itemId: string, answer: string): void {
    const item = this.store.answerActionItem(itemId, answer);
    this.notify(item.agentId, "human", `You asked: "${item.question}"\nAnswer: ${answer}`);
  }

  /** The human marks a task done (after merging, or for local review). */
  async markDone(taskId: string): Promise<void> {
    const task = this.task(taskId);
    this.moveTask(task, "done", { note: "Done" });
    await this.releaseDesk(task);
  }

  /** Moves review tasks forward when their PR was merged or closed on GitHub. */
  async syncPullRequests(): Promise<void> {
    for (const task of this.store.tasksWithStatus("review")) {
      if (!task.prUrl) continue;
      const state = await this.workspace.pullRequestState(task.prUrl).catch(() => null);
      if (state === "merged") {
        this.moveTask(task, "done", { note: "Merged" });
        await this.releaseDesk(task);
        const lead = this.store.lead();
        this.notify(lead.id, "Cubicle", `The PR for ${task.id} "${task.title}" was merged.`);
      } else if (state === "closed") {
        this.moveTask(task, "assigned", { note: "PR closed without merging" });
        if (task.assigneeId) this.notify(this.store.lead().id, "Cubicle", `The PR for ${task.id} was closed without merging.`);
      } else if (state === "open") {
        await this.collectFeedback(task);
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

    const worker = task.assigneeId ? this.store.agent(task.assigneeId) : undefined;
    if (!worker || !task.branch) return;
    if (worker.taskId && worker.taskId !== task.id) {
      const note = `Review feedback waiting for ${worker.name}`;
      if (task.note !== note) this.store.updateTask(task.id, { note });
      return; // handled once they're free
    }

    try {
      await this.workspace.createDesk(worker.name, task.branch);
    } catch (error) {
      this.store.log(worker.id, "error", `Couldn't set up the desk for review feedback: ${(error as Error).message}`);
      return;
    }
    const who = [...new Set(fresh.map((i) => i.author))].join(", ");
    this.moveTask(task, "in_progress", { note: `Addressing review feedback from ${who}`, reviewSeen: seen });
    this.store.updateAgent(worker.id, { taskId: task.id, branch: task.branch });
    this.notify(worker.id, "Cubicle", feedbackNotice(task, fresh));
    this.notify(this.store.lead().id, "Cubicle", `Review feedback from ${who} on "${task.title}" went back to ${worker.name}.`);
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
