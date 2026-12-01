// A deterministic fake team for `cubicle --demo` and tests. No model, no
// network, no cost. It plays a believable session on a made-up online store:
// the lead reads the repo and plans three tasks, workers pick them up, one
// worker stops to ask the human a question, and everyone opens pull requests.
//
// It calls the same ToolHost as real agents (via MCP), so the demo exercises
// the real checks: the state machine, branch rules, trailer checks and all.
import type { Agent, Task } from "../../shared/types.js";
import type { Store } from "../core/store.js";
import { type ToolHost, ToolError } from "../core/tool-host.js";
import type { MemoryWorkspace } from "../workspace/memory.js";
import { summarizeTool } from "./stream-parser.js";
import type { AgentEvent, AgentRuntime, TurnRequest } from "./types.js";

interface DemoTask {
  title: string;
  description: string;
  files: string[];
  test: string;
  commit: string;
  question?: string;
}

export const DEMO_TASKS: DemoTask[] = [
  {
    title: "Add a dark mode toggle",
    description:
      "Add a light/dark switch to the header (src/layout/Header.tsx). Save the choice in localStorage and apply it before the first paint.\n\nDone when: the switch works, the choice survives a reload, and `npm test` passes.",
    files: ["src/layout/Header.tsx", "src/theme/theme.ts", "src/theme/theme.test.ts"],
    test: "npm test -- theme",
    commit: "Add dark mode toggle to the header",
  },
  {
    title: "Show a shipping estimate at checkout",
    description:
      "On the checkout page (src/checkout/Summary.tsx), show 'Arrives by <date>' using the rules in src/shipping/rules.ts.\n\nDone when: the estimate shows for every shipping option and has unit tests.",
    files: ["src/shipping/rules.ts", "src/checkout/Summary.tsx", "src/shipping/estimate.test.ts"],
    test: "npm test -- shipping",
    commit: "Show a delivery estimate at checkout",
    question: "Should the shipping estimate count business days only, or calendar days?",
  },
  {
    title: "Add tests for the cart total",
    description:
      "src/cart/total.ts has no tests. Cover discounts, free shipping over $50, and rounding.\n\nDone when: the new tests pass and coverage for total.ts is above 90%.",
    files: ["src/cart/total.ts", "src/cart/total.test.ts"],
    test: "npm test -- cart",
    commit: "Add tests for cart totals",
  },
];

export interface ScriptedOptions {
  store: Store;
  tools: () => ToolHost;
  workspace: MemoryWorkspace;
  /** Milliseconds per step. 0 in tests. */
  stepMs?: number;
}

const COST_PER_TURN = 0.03;

export class ScriptedRuntime implements AgentRuntime {
  readonly name = "scripted";

  constructor(private readonly options: ScriptedOptions) {}

  runTurn(request: TurnRequest): AsyncIterable<AgentEvent> {
    return request.agent.role === "lead" ? this.leadTurn(request) : this.workerTurn(request);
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

  private session(agent: Agent): AgentEvent {
    return { type: "session", sessionId: agent.sessionId ?? `demo-${agent.name.toLowerCase()}` };
  }

  // ---- lead ----

  private async *leadTurn({ agent, prompt, signal }: TurnRequest): AsyncGenerator<AgentEvent> {
    const { store } = this.options;
    const tools = this.options.tools();
    yield this.session(agent);
    yield { type: "thinking" };
    await this.pause(signal);

    const fromHuman = /From human:/.test(prompt);
    const tasks = store.tasks();

    if (fromHuman && tasks.length === 0) {
      yield { type: "text", text: "Let me look around the repo before I plan." };
      yield* this.call(signal, "Glob", { pattern: "src/**/*.tsx" });
      yield* this.call(signal, "Read", { file_path: "src/checkout/Summary.tsx" });
      yield* this.call(signal, "Read", { file_path: "src/cart/total.ts" });
      yield { type: "text", text: "Three small, independent pieces of work. I'll split them into one PR each." };
      for (const task of DEMO_TASKS) {
        yield* this.call(signal, "mcp__cubicle__create_task", { title: task.title }, () =>
          tools.createTask(agent.id, { title: task.title, description: task.description }),
        );
      }
      yield* this.assignFree(agent, signal);
      const backlog = store.tasksWithStatus("backlog").length;
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
        tools.sendMessage(agent.id, {
          to: "human",
          text: `Plan: ${DEMO_TASKS.length} tasks, one PR each. ${this.assignmentSummary()}${backlog ? ` ${backlog} more waits in the backlog for whoever frees up first.` : ""}`,
        }),
      );
      yield { type: "done", costUsd: COST_PER_TURN, summary: `Planned ${DEMO_TASKS.length} tasks and handed them out.` };
      return;
    }

    if (store.tasksWithStatus("backlog").length > 0 && store.workers().some((w) => !w.taskId)) {
      yield { type: "text", text: "Someone's free. Handing out the next task." };
      yield* this.assignFree(agent, signal);
      yield { type: "done", costUsd: COST_PER_TURN, summary: "Assigned the next task." };
      return;
    }

    const open = store.tasks().filter((t) => t.status !== "done");
    if (open.length > 0 && open.every((t) => t.status === "review") && /opened/.test(prompt)) {
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
        tools.sendMessage(agent.id, {
          to: "human",
          text: `All ${open.length} open tasks are in review. Each PR has a description and test notes. Merge when you're happy.`,
        }),
      );
      yield { type: "done", costUsd: COST_PER_TURN, summary: "Everything is in review." };
      return;
    }

    if (fromHuman) {
      yield* this.call(signal, "mcp__cubicle__send_message", { to: "human" }, () =>
        tools.sendMessage(agent.id, { to: "human", text: "Got it. I'll fold that into the plan once the current PRs are in review." }),
      );
    }
    yield { type: "done", costUsd: COST_PER_TURN / 2, summary: "Noted." };
  }

  private async *assignFree(lead: Agent, signal: AbortSignal): AsyncGenerator<AgentEvent> {
    const { store } = this.options;
    const tools = this.options.tools();
    for (const worker of store.workers()) {
      if (worker.taskId) continue;
      const next = store.tasksWithStatus("backlog")[0];
      if (!next) break;
      yield* this.call(signal, "mcp__cubicle__assign_task", { taskId: next.id }, () =>
        tools.assignTask(lead.id, { taskId: next.id, workerName: worker.name }),
      );
    }
  }

  private assignmentSummary(): string {
    const { store } = this.options;
    return store
      .workers()
      .filter((w) => w.taskId)
      .map((w) => `${w.name} has "${store.task(w.taskId!)?.title}".`)
      .join(" ");
  }

  // ---- workers ----

  private async *workerTurn({ agent, signal }: TurnRequest): AsyncGenerator<AgentEvent> {
    const { store, workspace } = this.options;
    const tools = this.options.tools();
    yield this.session(agent);
    yield { type: "thinking" };
    await this.pause(signal);

    const task = agent.taskId ? store.task(agent.taskId) : undefined;
    const script = task && DEMO_TASKS.find((d) => d.title === task.title);
    if (!task || !script) {
      yield { type: "text", text: "Thanks, noted." };
      yield { type: "done", costUsd: COST_PER_TURN / 3, summary: null };
      return;
    }

    if (task.status === "assigned") {
      yield* this.call(signal, "mcp__cubicle__get_my_task", {}, () => tools.getMyTask(agent.id));
      yield* this.call(signal, "mcp__cubicle__update_task", {}, () =>
        tools.updateTask(agent.id, { status: "in_progress", note: "Reading the code" }),
      );
      for (const file of script.files.slice(0, -1)) yield* this.call(signal, "Read", { file_path: file });

      if (script.question && !this.asked(agent, script.question)) {
        yield { type: "text", text: "The task doesn't say how to count days. That changes the result, so I'll ask." };
        yield* this.call(signal, "mcp__cubicle__ask_human", {}, () => tools.askHuman(agent.id, { question: script.question! }));
        yield { type: "done", costUsd: COST_PER_TURN, summary: "Waiting for an answer about shipping days." };
        return;
      }
    }

    yield* this.build(agent, task, script, signal);
    workspace.commit(task.branch!, script.commit);
    yield* this.call(signal, "Bash", { description: `git commit -m "${script.commit}"` });
    yield* this.call(signal, "mcp__cubicle__open_pull_request", {}, () =>
      tools.openPullRequest(agent.id, {
        title: script.commit,
        body: `## What\n${task.description.split("\n")[0]}\n\n## How I tested it\n\`${script.test}\` passes.`,
      }),
    );
    yield { type: "done", costUsd: COST_PER_TURN * 2, summary: `Opened a pull request for "${task.title}".` };
  }

  private async *build(agent: Agent, task: Task, script: DemoTask, signal: AbortSignal): AsyncGenerator<AgentEvent> {
    yield { type: "text", text: `Plan: change ${script.files.length - 1} files and add tests.` };
    yield* this.call(signal, "TodoWrite", {});
    for (const file of script.files) {
      yield* this.call(signal, "Edit", { file_path: file });
      await this.pause(signal);
    }
    yield* this.call(signal, "Bash", { description: script.test });
    await this.pause(signal, 2);
    yield { type: "text", text: "All tests pass." };
    yield* this.call(signal, "mcp__cubicle__update_task", {}, () =>
      this.options.tools().updateTask(agent.id, { status: "in_progress", note: "Tests pass, opening a PR" }),
    );
    void task;
  }

  private asked(agent: Agent, question: string): boolean {
    return this.options.store.snapshot().actionItems.some((i) => i.agentId === agent.id && i.question === question);
  }
}
