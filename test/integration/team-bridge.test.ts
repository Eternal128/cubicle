// The bridge as your Claude Code sees it: a real MCP client, talking to the
// bridge, which drives a running (demo) office over its local API.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { createTeamBridge } from "../../src/server/bridge/team-bridge.js";
import { demoApp, text, type ToolCall } from "../helpers.js";

let app: App;
let claude: Client;

beforeEach(async () => {
  app = await demoApp({ approvePlans: true });
  const [mine, theirs] = InMemoryTransport.createLinkedPair();
  await createTeamBridge(async () => app.url).connect(theirs);
  claude = new Client({ name: "claude-code", version: "1.0.0" });
  await claude.connect(mine);
});

afterEach(async () => {
  await claude.close();
  await app.close();
});

const call = (name: string, args: Record<string, unknown> = {}) => claude.callTool({ name, arguments: args }) as Promise<ToolCall>;

it("hands work to the team, shows the plan as a question, and passes on the user's answer", async () => {
  expect((await claude.listTools()).tools.map((t) => t.name).sort()).toEqual(["team_answer", "team_request", "team_status"]);
  expect((await claude.listPrompts()).prompts.map((p) => p.name)).toEqual(["team"]);

  expect(text(await call("team_request", { request: "Polish the store before launch: dark mode, a shipping estimate, and cart tests." }))).toMatch(
    /^Sent to Dr\. Deadline, who plans it now\. Watch the team at http:\/\/localhost:\d+/,
  );
  expect(app.store.running).toBe(true);
  await app.orchestrator.whenIdle();

  const status = text(await call("team_status"));
  const plan = app.store.snapshot().actionItems.find((i) => i.plan && i.answer === null)!;
  expect(status).toContain(`- [${plan.id}] Dr. Deadline has a plan: Here's my plan: 3 tasks, one pull request each. Start it?`);
  expect(status).toContain("Choice 1: Start (recommended)");
  expect(status).toContain("- Add a dark mode toggle: in a plan the user hasn't started");

  expect(text(await call("team_answer", { questionId: plan.id, answer: "Start" }))).toMatch(/^Answered "Start"/);
  await app.orchestrator.whenIdle();
  expect(app.store.tasks().some((t) => t.assigneeId === "ada")).toBe(true);

  const again = await call("team_answer", { questionId: plan.id, answer: "Start" });
  expect(again.isError).toBe(true);
  expect(text(again)).toMatch(/Already answered/);
  const bad = await call("team_answer", { questionId: "../settings", answer: "x" });
  expect(bad.isError).toBe(true);
  expect(text(bad)).toMatch(/Use a question id from team_status/);
});

it("says plainly when the office can't be reached", async () => {
  const [mine, theirs] = InMemoryTransport.createLinkedPair();
  await createTeamBridge(async () => {
    throw new Error("Cubicle didn't start. Its messages are in /repo/.cubicle/background.log.");
  }).connect(theirs);
  const offline = new Client({ name: "claude-code", version: "1.0.0" });
  await offline.connect(mine);
  const result = (await offline.callTool({ name: "team_status", arguments: {} })) as ToolCall;
  expect(result.isError).toBe(true);
  expect(text(result)).toMatch(/Cubicle didn't start/);
  await offline.close();
});
