// Cubicle's MCP server: the "office phone" agents use to act. Each agent has
// its own endpoint, /mcp/<agentId>, and sees only the tools for its role.
// Every tool is a thin wrapper around ToolHost; inputs are validated by the
// zod shapes in shared/schemas.ts before ToolHost sees them.
//
// Stateless Streamable HTTP: a fresh server and transport per request. Agent
// identity comes from the URL, which only Cubicle hands out (and the HTTP
// layer only accepts requests from this machine).
import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  askHumanInput,
  requestWebsiteInput,
  assignTaskInput,
  createTaskInput,
  dropTaskInput,
  editTaskInput,
  openPullRequestInput,
  sendMessageInput,
  replyToReviewInput,
  reportTestsInput,
  submitReviewInput,
  updateTaskInput,
} from "../../shared/schemas.js";
import type { Agent } from "../../shared/types.js";
import { ToolError, type ToolHost } from "../core/tool-host.js";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

async function respond(fn: () => string | Promise<string>): Promise<ToolResult> {
  try {
    return { content: [{ type: "text", text: await fn() }] };
  } catch (error) {
    if (error instanceof ToolError) return { content: [{ type: "text", text: error.message }], isError: true };
    return { content: [{ type: "text", text: `Cubicle error: ${(error as Error).message}` }], isError: true };
  }
}

/** The tool names each role gets. Exported for tests and docs. */
const AUDITOR_TOOLS = ["list_tasks", "get_my_task", "submit_review", "send_message", "ask_human"];

export const ROLE_TOOLS: Record<Agent["role"], string[]> = {
  lead: ["list_tasks", "create_task", "edit_task", "drop_task", "assign_task", "send_message", "ask_human"],
  worker: ["list_tasks", "get_my_task", "update_task", "open_pull_request", "get_pr_checks", "update_from_main", "reply_to_review", "send_message", "ask_human", "request_website"],
  qa: ["list_tasks", "get_my_task", "report_tests", "send_message", "ask_human", "request_website"],
  // The auditors and the reviewer read and judge; they share one hand-back tool.
  security: AUDITOR_TOOLS,
  accessibility: AUDITOR_TOOLS,
  performance: AUDITOR_TOOLS,
  reviewer: AUDITOR_TOOLS,
};

export function createMcpServer(agent: Agent, tools: ToolHost): McpServer {
  const server = new McpServer({ name: "cubicle", version: "1.0.0" });
  const id = agent.id;
  const has = (tool: string) => ROLE_TOOLS[agent.role].includes(tool);

  server.registerTool(
    "list_tasks",
    { description: "See the task board: every task with its status, assignee and pull request, plus which workers are free." },
    () => respond(() => tools.listTasks()),
  );

  server.registerTool(
    "send_message",
    { description: "Send a short message to a teammate by name, or to 'human'.", inputSchema: sendMessageInput },
    (input) => respond(() => tools.sendMessage(id, input)),
  );

  server.registerTool(
    "ask_human",
    {
      description:
        "Ask the human a question you can't answer yourself: a decision, an API key, an approval. When it's a choice, pass 2-4 options (your recommendation first, marked recommended) and the human picks one with a click; they can still type their own answer. End your turn after asking.",
      inputSchema: askHumanInput,
    },
    (input) => respond(() => tools.askHuman(id, input)),
  );

  if (has("request_website")) {
    // Only roles with a shell: theirs is the sandbox a website can be blocked by.
    server.registerTool(
      "request_website",
      {
        description:
          "Your commands run in a sandbox that blocks websites not on its list. When a command fails because a site is blocked (a <sandbox_violations> note, or a 403 from the proxy), ask for that one site here with why the work needs it. Don't try to get around the sandbox. End your turn after asking, or carry on with work that doesn't need the site.",
        inputSchema: requestWebsiteInput,
      },
      (input) => respond(() => tools.requestWebsite(id, input)),
    );
  }

  if (has("create_task")) {
    server.registerTool(
      "create_task",
      { description: "Add a task to the backlog. One task = one branch = one pull request.", inputSchema: createTaskInput },
      (input) => respond(() => tools.createTask(id, input)),
    );
  }

  if (has("edit_task")) {
    server.registerTool(
      "edit_task",
      { description: "Change a backlog task's title, description or what it waits for, before anyone starts it.", inputSchema: editTaskInput },
      (input) => respond(() => tools.editTask(id, input)),
    );
  }

  if (has("drop_task")) {
    server.registerTool(
      "drop_task",
      { description: "Take a task nobody is on off the board (not started, or its pull request was closed), when the human no longer wants it or the plan changed.", inputSchema: dropTaskInput },
      (input) => respond(() => tools.dropTask(id, input)),
    );
  }

  if (has("assign_task")) {
    server.registerTool(
      "assign_task",
      {
        description: "Give a task to a free worker. Cubicle creates their branch and worktree and wakes them up.",
        inputSchema: assignTaskInput,
      },
      (input) => respond(() => tools.assignTask(id, input)),
    );
  }

  if (has("get_my_task")) {
    server.registerTool("get_my_task", { description: "Read your current task, its branch and its full description." }, () =>
      respond(() => tools.getMyTask(id)),
    );
  }

  if (has("get_pr_checks")) {
    server.registerTool(
      "get_pr_checks",
      {
        description:
          "Read the CI checks on your own task's pull request: one line each with the check's name, its state (pending, passing or failing) and GitHub's description. Takes no input. Use it when CI fails: gh is blocked in your sandbox, so Cubicle reads GitHub for you.",
      },
      () => respond(() => tools.getPrChecks(id)),
    );
  }

  if (has("update_from_main")) {
    server.registerTool(
      "update_from_main",
      {
        description:
          "Merge the base branch (main) into your task's branch, in your worktree. Takes no input. Use it when you need something merged after you branched, such as another task's fix that your tests or QA's run depend on. You can't run git merge yourself. Commit your work first; conflicts are left in your files for you to resolve.",
      },
      () => respond(() => tools.updateFromMain(id)),
    );
  }

  if (has("update_task")) {
    server.registerTool(
      "update_task",
      {
        description:
          "Mark your task in progress and leave a one-line note on where you are. Not needed after open_pull_request, which moves the task to review itself.",
        inputSchema: updateTaskInput,
      },
      (input) => respond(() => tools.updateTask(id, input)),
    );
  }

  if (has("open_pull_request")) {
    server.registerTool(
      "open_pull_request",
      {
        description:
          "When your work is committed and tested: Cubicle checks your commits, pushes your branch and opens a pull request. Your task moves to review.",
        inputSchema: openPullRequestInput,
      },
      (input) => respond(() => tools.openPullRequest(id, input)),
    );
  }

  if (has("report_tests")) {
    server.registerTool(
      "report_tests",
      {
        description:
          "Hand back the task you tested: pass or fail, the test files you added, a note, and for a fail each problem. Cubicle then runs the tests itself and pushes yours to the pull request.",
        inputSchema: reportTestsInput,
      },
      (input) => respond(() => tools.reportTests(id, input)),
    );
  }

  if (has("submit_review")) {
    server.registerTool(
      "submit_review",
      {
        description:
          "Hand back the task you reviewed: approve, or request_changes with what must change. Every finding has a severity (critical, required, optional, nit), one of the five areas, and a file. Cubicle checks the verdict matches the findings. Mark a problem that was already there, or is outside the task, with outsideTask: true: the human decides about it, not the builder.",
        inputSchema: submitReviewInput,
      },
      (input) => respond(() => tools.submitReview(id, input)),
    );
  }

  if (has("reply_to_review")) {
    server.registerTool(
      "reply_to_review",
      {
        description:
          "After review feedback: post a short reply on your pull request saying what you changed, and anything you disagreed with and why.",
        inputSchema: replyToReviewInput,
      },
      (input) => respond(() => tools.replyToReview(id, input)),
    );
  }

  return server;
}

/** Handles POST /mcp/<agentId>. */
export async function handleMcpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  body: unknown,
  agent: Agent,
  tools: ToolHost,
): Promise<void> {
  const server = createMcpServer(agent, tools);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}
