// A saved team history for the report tests: four days of work by a small
// team, as .cubicle/state.json and .cubicle/events.jsonl would hold it.
// Fixed times, so every number the report gives is known in advance.
import type { ActionItem, Agent, CodeReview, QaResult, Role, Task, TeamState } from "../../src/shared/types.js";
import type { HistoryEvent } from "../../src/server/core/report.js";

export const T0 = Date.UTC(2026, 10, 1); // 2026-11-01 00:00 UTC
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
/** Halfway through day three: 2026-11-03 12:00 UTC. */
export const SINCE = T0 + 2 * DAY + 12 * HOUR;

/** Titles with a comma and with quotes, to prove the CSV export keeps them whole. */
export const TITLE_COMMA = "Add dark mode, with a toggle";
export const TITLE_QUOTES = 'Fix the "Save" button';
export const ISSUE = 'Toggle state isn\'t saved, so "dark" resets on reload';

const agent = (id: string, name: string, role: Role, costUsd = 0): Agent => ({
  id,
  name,
  role,
  skill: null,
  model: null,
  paused: false,
  status: "idle",
  activity: null,
  taskId: null,
  branch: null,
  sessionId: null,
  costUsd,
  turns: 0,
});

const task = (id: string, title: string, patch: Partial<Task> = {}): Task => ({
  id,
  title,
  description: `Do it: ${title}`,
  status: "spec_ready",
  assigneeId: null,
  branch: null,
  prUrl: null,
  note: null,
  createdAt: T0,
  updatedAt: T0,
  ...patch,
});

const qa = (at: number, passed: boolean, verified = true, failures: QaResult["failures"] = []): QaResult => ({
  passed,
  command: "npm test",
  exitCode: passed ? 0 : 1,
  output: "",
  verified,
  testsAdded: [],
  notes: passed ? "All tests pass" : "One test fails",
  failures,
  at,
});

const review = (at: number, approved: boolean, changesAsked: number, findings: CodeReview["findings"] = []): CodeReview => ({
  approved,
  summary: approved ? "Looks good" : "Needs changes",
  findings,
  doneWell: ["Small change"],
  commit: "abc123",
  changesAsked,
  at,
});

const item = (id: string, agentId: string, question: string, at: number, patch: Partial<ActionItem> = {}): ActionItem => ({
  id,
  agentId,
  question,
  answer: null,
  at,
  ...patch,
});

export function reportHistory(): { state: TeamState; events: HistoryEvent[] } {
  const events: HistoryEvent[] = [];
  const onTask = (at: number, t: Task) => events.push({ at, type: "task", task: { ...t, updatedAt: at } });
  const onAgent = (at: number, a: Agent) => events.push({ at, type: "agent", agent: a });
  const onItem = (at: number, i: ActionItem) => events.push({ at, type: "action", item: i });

  const lead = agent("lead", "Grace", "lead");
  const ada = agent("ada", "Ada", "worker");
  const linus = agent("linus", "Linus", "worker");
  const margaret = agent("qa", "Margaret", "qa");
  const edsger = agent("reviewer", "Edsger", "reviewer");
  const radia = agent("security", "Radia", "security");

  // Day 0: the first plan is sent back with a change, the second is started.
  const plan1 = item("ask_plan1", "lead", "Here's my plan: 3 tasks. Start it?", T0, { plan: { taskIds: ["task_1"] } });
  onItem(T0, plan1);
  onItem(T0 + 1 * HOUR, { ...plan1, answer: "Split the login task, please" });
  const plan2 = item("ask_plan2", "lead", "Here's my plan: 4 tasks. Start it?", T0 + 3 * HOUR, { plan: { taskIds: ["task_1", "task_2"] } });
  onItem(T0 + 3 * HOUR, plan2);
  onItem(T0 + 4 * HOUR, { ...plan2, answer: "Start" });
  const q1 = item("ask_q1", "ada", "Use CSS variables or a theme file?", T0 + 5 * HOUR);
  onItem(T0 + 5 * HOUR, q1);
  onAgent(T0 + 6 * HOUR, { ...lead, costUsd: 0.1 });
  onItem(T0 + 12 * HOUR, { ...q1, answer: "CSS variables" });

  // Task 1: QA passes first time; the reviewer asks for changes once, then approves. Merged on day 2.
  let t1 = task("task_1", TITLE_COMMA, { assigneeId: "ada", branch: "feat/dark-mode" });
  onTask(T0, t1);
  t1 = { ...t1, status: "in_progress" };
  onTask(T0 + 8 * HOUR, t1);
  t1 = { ...t1, status: "checks", prUrl: "https://github.com/acme/shop/pull/1" };
  onTask(T0 + DAY, t1);
  onAgent(T0 + DAY, { ...ada, costUsd: 0.5 });
  t1 = { ...t1, qa: qa(T0 + DAY + HOUR, true, false) };
  onTask(T0 + DAY + HOUR, t1);
  onAgent(T0 + DAY + HOUR, { ...margaret, costUsd: 0.2 });
  const failed = review(T0 + DAY + 2 * HOUR, false, 1, [
    { severity: "required", axis: "correctness", file: "src/theme.ts", line: 12, issue: ISSUE, fix: "Save it in localStorage" },
    { severity: "nit", axis: "readability", file: "src/theme.ts", issue: "Rename toggle() to toggleTheme()" },
  ]);
  t1 = { ...t1, reviews: { review: failed } };
  onTask(T0 + DAY + 2 * HOUR, t1);
  t1 = { ...t1, reviews: { review: review(T0 + DAY + 5 * HOUR, true, 1) } };
  onTask(T0 + DAY + 5 * HOUR, t1);
  onAgent(T0 + DAY + 5 * HOUR, { ...edsger, costUsd: 0.15 });
  t1 = { ...t1, status: "review" };
  onTask(T0 + DAY + 6 * HOUR, t1);
  onAgent(T0 + 2 * DAY, { ...ada, costUsd: 1.2 });
  t1 = { ...t1, status: "done", note: "Merged" };
  onTask(T0 + 2 * DAY, t1);

  // A question dismissed just after SINCE, and a website allowed on day 3.
  const q2 = item("ask_q2", "linus", "Should the button be blue?", T0 + 2 * DAY);
  onItem(T0 + 2 * DAY, q2);
  onItem(T0 + 2 * DAY + 13 * HOUR, { ...q2, answer: "", dismissed: true });
  const web = item("ask_web", "linus", "May I reach registry.yarnpkg.com?", T0 + 3 * DAY, { website: { domain: "registry.yarnpkg.com" } });
  onItem(T0 + 3 * DAY, web);
  onItem(T0 + 3 * DAY + HOUR, { ...web, answer: "Allow" });

  // Task 2: QA sends it back once, then everything passes. Waiting for the human.
  let t2 = task("task_2", TITLE_QUOTES, { assigneeId: "linus", branch: "feat/save-button" });
  onTask(T0, t2);
  t2 = { ...t2, status: "in_progress" };
  onTask(T0 + 2 * DAY, t2);
  t2 = { ...t2, status: "checks", prUrl: "https://github.com/acme/shop/pull/2" };
  onTask(T0 + 3 * DAY, t2);
  onAgent(T0 + 3 * DAY, { ...linus, costUsd: 0.8 });
  t2 = { ...t2, qa: qa(T0 + 3 * DAY + HOUR, false, true, [{ test: "save.test.ts", reason: "Saves twice" }]) };
  onTask(T0 + 3 * DAY + HOUR, t2);
  t2 = { ...t2, qa: qa(T0 + 3 * DAY + 4 * HOUR, true) };
  onTask(T0 + 3 * DAY + 4 * HOUR, t2);
  onAgent(T0 + 3 * DAY + 4 * HOUR, { ...margaret, costUsd: 0.45 });
  t2 = { ...t2, reviews: { security: review(T0 + 3 * DAY + 5 * HOUR, true, 0) } };
  onTask(T0 + 3 * DAY + 5 * HOUR, t2);
  onAgent(T0 + 3 * DAY + 5 * HOUR, { ...radia, costUsd: 0.1 });
  t2 = {
    ...t2,
    reviews: {
      ...t2.reviews,
      review: review(T0 + 3 * DAY + 6 * HOUR, true, 0, [{ severity: "optional", axis: "performance", file: "src/save.ts", issue: "Debounce the save" }]),
    },
    status: "review",
  };
  onTask(T0 + 3 * DAY + 6 * HOUR, t2);
  onAgent(T0 + 3 * DAY + 6 * HOUR, { ...edsger, costUsd: 0.3 });
  onAgent(T0 + 3 * DAY + 7 * HOUR, { ...lead, costUsd: 0.3 });

  // Task 3 is in checks; task 4 hasn't been started.
  let t3 = task("task_3", "Add a login rate limit", { assigneeId: "ada", branch: "feat/rate-limit" });
  onTask(T0, t3);
  t3 = { ...t3, status: "checks", prUrl: "https://github.com/acme/shop/pull/3" };
  onTask(T0 + 4 * DAY, t3);
  const t4 = task("task_4", "Write the docs");
  onTask(T0, t4);
  const q3 = item("ask_q3", "ada", "Which limit: 5 or 10 tries?", T0 + 4 * DAY);
  onItem(T0 + 4 * DAY, q3);

  events.sort((a, b) => a.at - b.at);
  const last = (id: string) => [...events].reverse().find((e) => e.type === "task" && e.task.id === id) as Extract<HistoryEvent, { type: "task" }>;
  const state: TeamState = {
    repoName: "shop",
    running: false,
    demo: false,
    agents: [
      { ...lead, costUsd: 0.3 },
      { ...ada, costUsd: 1.2 },
      { ...linus, costUsd: 0.8 },
      { ...margaret, costUsd: 0.45 },
      { ...edsger, costUsd: 0.3 },
      { ...radia, costUsd: 0.1 },
    ],
    tasks: ["task_1", "task_2", "task_3", "task_4"].map((id) => last(id).task),
    messages: [],
    actionItems: [
      { ...plan1, answer: "Split the login task, please" },
      { ...plan2, answer: "Start" },
      { ...q1, answer: "CSS variables" },
      { ...q2, answer: "", dismissed: true },
      { ...web, answer: "Allow" },
      q3,
    ],
    log: [],
  };
  return { state, events };
}
