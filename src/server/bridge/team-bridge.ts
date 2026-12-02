// `cubicle mcp`: Cubicle's team, from your own Claude Code session. You keep
// working in Claude Code as usual; when you want the team on something, your
// Claude hands it over, checks how it's going, and brings you the team's
// questions. It talks to the office through the same local API as the UI
// (never the agents' own MCP endpoints), and only ever answers a question
// with what you decided.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { answerBody, sendMessageBody } from "../../shared/schemas.js";
import type { ActionItem, TeamState } from "../../shared/types.js";
import { label } from "../core/tasks.js";

/** Finds the running office (starting it if needed) and returns its URL. */
export type FindOffice = () => Promise<string>;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

async function call(url: string, path: string, init?: { method: "POST"; body: unknown }): Promise<unknown> {
  const res = await fetch(`${url}${path}`, init ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(init.body) } : undefined);
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Cubicle answered ${res.status}`);
  return data;
}

async function attempt(fn: () => Promise<string>): Promise<ToolResult> {
  try {
    return ok(await fn());
  } catch (error) {
    return fail((error as Error).message);
  }
}

/** One question for you, with its choices, the way your Claude can show it. */
function describeQuestion(item: ActionItem, state: TeamState): string {
  const who = state.agents.find((a) => a.id === item.agentId)?.name ?? item.agentId;
  const lines = [`- [${item.id}] ${who}${item.plan ? " has a plan" : " asks"}: ${item.question}`];
  if (item.plan) {
    item.plan.taskIds.forEach((id, i) => {
      const task = state.tasks.find((t) => t.id === id);
      if (task) lines.push(`    ${i + 1}. ${task.title}${task.spec?.goal ? `: ${task.spec.goal}` : ""}`);
    });
  }
  for (const [i, o] of (item.options ?? []).entries()) {
    lines.push(`    Choice ${i + 1}: ${o.label}${o.recommended ? " (recommended)" : ""}${o.description ? `: ${o.description}` : ""}`);
  }
  return lines.join("\n");
}

/** The team at a glance: questions first (work waits on them), then tasks, then who's doing what. */
export function describeTeam(state: TeamState, url: string): string {
  const questions = state.actionItems.filter((i) => i.answer === null);
  const tasks = state.tasks.filter((t) => t.status !== "done");
  const done = state.tasks.length - tasks.length;
  const busy = state.agents.filter((a) => a.status === "working" || a.status === "thinking");
  return [
    `Office: ${url} (the team is ${state.running ? "running" : "stopped"})`,
    questions.length > 0
      ? `\nQuestions for the user (${questions.length}). Show each one with its choices, and answer with team_answer only what the user decides:\n${questions.map((q) => describeQuestion(q, state)).join("\n")}`
      : "\nNo questions for the user.",
    tasks.length > 0
      ? `\nTasks:\n${tasks
          .map((t) => {
            const who = t.assigneeId ? state.agents.find((a) => a.id === t.assigneeId)?.name : null;
            return `- ${t.title}: ${t.awaitingApproval ? "in a plan the user hasn't started" : label(t.status)}${who ? `, ${who}` : ""}${t.prUrl ? `, ${t.prUrl}` : ""}`;
          })
          .join("\n")}`
      : "\nNo open tasks.",
    done > 0 ? `${done} task${done === 1 ? "" : "s"} done.` : "",
    busy.length > 0 ? `\nWorking now: ${busy.map((a) => `${a.name}${a.activity ? ` (${a.activity})` : ""}`).join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function createTeamBridge(findOffice: FindOffice): McpServer {
  const server = new McpServer({ name: "cubicle", version: "1.0.0" });

  server.registerTool(
    "team_request",
    {
      description:
        "Hand work to Cubicle's team of agents (a lead, builders, and checkers for QA, security, accessibility, performance and code review), working in parallel in their own copies of this repo. Use it when the user asks for the team, or for a change that's big enough to run alongside you. Cubicle starts in the background if it isn't running. The lead plans first; the plan then shows in team_status as a question for the user.",
      inputSchema: {
        request: sendMessageBody.shape.text.describe("What the user wants built, in their words, with any detail they gave"),
        branch: sendMessageBody.shape.branch.describe(
          "Only when the user gives a branch name for the work (a ticket's branch, like feature/PROJ-123-add-retry): the team builds it in parts at the same time and ships it as one pull request on that branch",
        ),
      },
    },
    ({ request, branch }) =>
      attempt(async () => {
        const url = await findOffice();
        await call(url, "/api/messages", { method: "POST", body: { text: request, ...(branch ? { branch } : {}) } });
        const state = (await call(url, "/api/state")) as TeamState;
        const lead = state.agents.find((a) => a.role === "lead")?.name ?? "The lead";
        return `Sent to ${lead}, who plans it now. Watch the team at ${url}. Check team_status in a minute: the plan, and anything else the team needs, shows there as questions for the user.`;
      }),
  );

  server.registerTool(
    "team_status",
    {
      description:
        "How Cubicle's team is doing: questions waiting for the user (with their choices), every open task with its status and pull request, and who's working on what.",
    },
    () =>
      attempt(async () => {
        const url = await findOffice();
        return describeTeam((await call(url, "/api/state")) as TeamState, url);
      }),
  );

  server.registerTool(
    "team_answer",
    {
      description:
        "Answer one of the team's questions from team_status with the user's decision: one of its choices (e.g. Start for a plan, Allow for a website) or their own words. Only answer what the user decided. Never start a plan, allow a website or make a product decision on your own.",
      inputSchema: {
        questionId: z.string().regex(/^ask_\w+$/, "Use a question id from team_status, like ask_ab12cd34.").describe("The id in brackets in team_status"),
        answer: answerBody.shape.answer.describe("The choice's label exactly, or the user's own answer"),
      },
    },
    ({ questionId, answer }) =>
      attempt(async () => {
        const url = await findOffice();
        await call(url, `/api/actions/${questionId}/answer`, { method: "POST", body: { answer } });
        return `Answered "${answer}". The team carries on; check team_status for what's next.`;
      }),
  );

  // Shows in Claude Code as /mcp__cubicle__team <request>.
  server.registerPrompt(
    "team",
    {
      description: "Give Cubicle's team something to build",
      argsSchema: { request: z.string().describe("What the team should build") },
    },
    ({ request }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Give this to Cubicle's team with team_request: ${request}\nThen tell me where to watch. When the lead's plan is ready (team_status), show it to me with its choices and wait for my answer.`,
          },
        },
      ],
    }),
  );

  return server;
}
