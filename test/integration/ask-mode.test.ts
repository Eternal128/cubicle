// Ask / Build mode per message: the REST contract, and the lead's planning
// tools refusing (through a real MCP client) in a turn started only by Ask.
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import type { AgentEvent, TurnRequest } from "../../src/server/runtime/types.js";
import { demoApp, mcpClient, text, type ToolCall } from "../helpers.js";

let app: App;
beforeEach(async () => {
  app = await demoApp();
});
afterEach(() => app.close());

const post = (body: object) => fetch(`${app.url}/api/messages`, { method: "POST", body: JSON.stringify(body) });

describe("POST /api/messages mode", () => {
  it("accepts ask, build or nothing", async () => {
    for (const body of [{ text: "a", mode: "ask" }, { text: "b", mode: "build" }, { text: "c" }]) {
      const res = await post(body);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
    app.orchestrator.stop();
  });

  it("refuses any other mode", async () => {
    const res = await post({ text: "a", mode: "chat" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/mode/);
  });

  it("refuses ask together with a branch, and starts nothing", async () => {
    const res = await post({ text: "PROJ-1: Retry uploads", branch: "feature/PROJ-1-retry", mode: "ask" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('A ticket is always built: leave out `mode: "ask"` when you give a branch.');
    expect(app.store.tasks()).toEqual([]);
    expect(app.store.running).toBe(false);
  });
});

describe("planning tools in an Ask turn", () => {
  let lead: Client;
  /** The lead's turns are held open here, so the test can call tools "during" them. */
  let finish: (() => void)[];
  let prompts: string[];

  beforeEach(async () => {
    finish = [];
    prompts = [];
    const held = async function* ({ agent, prompt }: TurnRequest): AsyncGenerator<AgentEvent> {
      if (agent.role !== "lead") return;
      prompts.push(prompt);
      await new Promise<void>((resolve) => finish.push(resolve));
    };
    // Swap the scripted team for turns that wait for the test.
    (app.orchestrator as unknown as { runtime: object }).runtime = { name: "held", runTurn: held };
    lead = await mcpClient(app, "lead");
    app.orchestrator.start();
  });
  afterEach(async () => {
    for (const done of finish) done();
    await lead.close();
  });

  const call = (name: string, args: Record<string, unknown>) => lead.callTool({ name, arguments: args }) as Promise<ToolCall>;
  const create = (title: string) => call("create_task", { title, description: "d", goal: "g", acceptance: ["a"], risk: "low" });
  const turn = async (n: number) => {
    while (finish.length < n) await new Promise((resolve) => setImmediate(resolve));
  };
  const end = async () => {
    finish.at(-1)!();
    await app.orchestrator.whenIdle();
  };
  /** Ends this turn when another is due straight after it, so the office won't go idle in between. */
  const next = () => finish.at(-1)!();

  it("refuses create, edit, drop and assign with a plain sentence, then allows them in a Build turn", async () => {
    app.tools.humanMessage("Plan it", undefined, "build");
    await turn(1);
    const taskId = /task_\w+/.exec(text(await create("First")))![0];
    await end();

    app.tools.humanMessage("What is the plan?", undefined, "ask");
    await turn(2);
    expect(prompts[1]).toContain("From human (Ask mode");
    const refused = [
      await create("Second"),
      await call("edit_task", { taskId, title: "Renamed" }),
      await call("drop_task", { taskId }),
      await call("assign_task", { taskId, workerName: "ada" }),
    ];
    for (const result of refused) {
      expect(result.isError).toBe(true);
      expect(text(result)).toBe("This was a question (Ask mode): answer it with send_message. Ask the human to resend it in Build mode if they want it built.");
    }
    expect(app.store.tasks().map((t) => [t.title, t.status])).toEqual([["First", "spec_ready"]]);
    expect((await call("send_message", { to: "human", text: "One task." })).isError).toBeFalsy();
    await end();

    app.tools.humanMessage("Build the second one", undefined, "build");
    await turn(3);
    expect((await create("Second")).isError).toBeFalsy();
    await end();
  });

  it.each([
    ["a Build message", () => app.tools.humanMessage("And build this", undefined, "build")],
    ["a message with no mode", () => app.tools.humanMessage("And this")],
    ["other mail", () => app.orchestrator.notify("lead", "Cubicle", "A PR was merged.")],
  ])("gives the Ask a turn of its own when %s waits with it", async (_name, other) => {
    app.orchestrator.pause("lead");
    app.tools.humanMessage("What is the plan?", undefined, "ask");
    other();
    app.orchestrator.resume("lead");
    await turn(1);
    expect(prompts[0]).toContain("What is the plan?");
    expect((await create("Mixed")).isError).toBe(true);
    next();
    await turn(2);
    expect(prompts[1]).not.toContain("What is the plan?");
    expect((await create("Mixed")).isError).toBeFalsy();
    await end();
  });

  it("keeps an Ask that arrives mid-turn for a turn of its own, and lets a Build one lift an Ask turn", async () => {
    let delivers = true;
    (app.orchestrator as unknown as { runtime: { deliver: () => boolean } }).runtime.deliver = () => delivers;
    app.tools.humanMessage("Plan it");
    await turn(1);
    app.tools.humanMessage("How long?", undefined, "ask");
    expect((await create("Still planning")).isError).toBeFalsy();
    next();

    await turn(2);
    expect(prompts[1]).toContain("From human (Ask mode");
    expect((await create("Nope")).isError).toBe(true);
    app.tools.humanMessage("Actually, build it", undefined, "build");
    expect((await create("Now yes")).isError).toBeFalsy();
    delivers = false;
    await end();
  });

  it("keeps an Ask sent to a paused lead as a question", async () => {
    app.orchestrator.pause("lead");
    app.tools.humanMessage("How long?", undefined, "ask");
    app.orchestrator.resume("lead");
    await turn(1);
    expect((await create("Nope")).isError).toBe(true);
    await end();
  });
});
