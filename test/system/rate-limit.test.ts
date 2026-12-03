// An agent stopped by a rate limit waits it out on an injected clock.
import { describe, expect, it } from "vitest";
import { type Clock, Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { AgentEvent, AgentRuntime, RateLimit, TurnRequest } from "../../src/server/runtime/types.js";
import { ScriptedRuntime } from "../../src/server/runtime/scripted.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { configSchema } from "../../src/shared/schemas.js";

const HOUR = 3_600_000;
const START = 1_800_000_000_000;

function fakeClock() {
  let now = START;
  let timers: { at: number; fn: () => void }[] = [];
  const clock: Clock = {
    now: () => now,
    setTimer(fn, ms) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => (timers = timers.filter((t) => t !== timer));
    },
  };
  const advance = (ms: number) => {
    now += ms;
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    for (const t of due) t.fn();
  };
  return { clock, advance, pending: () => timers.length };
}

/** Each turn takes the next outcome: a rate limit, an ordinary error, or success. */
function setup(outcomes: (RateLimit | "error")[], store = Store.load(initialState("repo", 1, true), null), time = fakeClock()) {
  const prompts: string[] = [];
  const runtime: AgentRuntime = {
    name: "limited",
    async *runTurn(request: TurnRequest) {
      prompts.push(request.prompt);
      const next = outcomes.shift();
      if (next) yield { type: "error", message: "Nope", ...(next === "error" ? {} : { rateLimit: next }) };
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    clock: time.clock,
  });
  orchestrator.start();
  const say = async (text: string) => {
    orchestrator.notify("lead", "human", text);
    await orchestrator.whenIdle();
  };
  const lead = () => store.agent("lead")!;
  const items = () => store.snapshot().actionItems;
  return { orchestrator, store, prompts, say, lead, items, ...time };
}

const inAnHour = { resetsAt: (START + HOUR) / 1000 };

describe("rate limits", () => {
  it("waits, keeps mail, and resumes after the reset time", async () => {
    const t = setup([inAnHour]);
    await t.say("Plan it");
    expect(t.lead()).toMatchObject({ status: "idle", rateLimitedUntil: START + HOUR });
    expect(t.lead().activity).toMatch(/^Rate limited: resumes /);
    expect(t.orchestrator.isRateLimited("lead")).toBe(true);

    await t.say("Also this");
    t.advance(HOUR - 1);
    await t.orchestrator.whenIdle();
    expect(t.prompts).toHaveLength(1);

    t.advance(1);
    await t.orchestrator.whenIdle();
    expect(t.prompts).toHaveLength(2);
    expect(t.prompts[1]).toContain("Also this");
    expect(t.prompts[1]).toContain("The rate limit has reset");
    expect(t.orchestrator.isRateLimited("lead")).toBe(false);
    expect(t.items()).toEqual([]);
  });

  it("waits again when limited right after resuming", async () => {
    const t = setup([inAnHour, inAnHour]);
    await t.say("Plan it");
    t.advance(HOUR);
    await t.orchestrator.whenIdle();
    // The reset time is now past: no immediate retry.
    expect(t.lead().rateLimitedUntil).toBe(START + HOUR + 120_000);
    expect(t.prompts).toHaveLength(2);
  });

  it.each([
    ["can't be read", {}, "can't tell when"],
    ["is beyond the cap", { resetsAt: (START + 7 * HOUR) / 1000 }, "more than the 6 hours"],
  ])("raises one action item and doesn't retry when the reset %s", async (_, limit, words) => {
    const t = setup([limit, limit]);
    await t.say("Plan it");
    expect(t.items()).toHaveLength(1);
    expect(t.items()[0]!.question).toContain(words);
    expect(t.pending()).toBe(0);
    expect(t.prompts).toHaveLength(1);
    await t.say("More news");
    expect(t.items()).toHaveLength(1);
  });

  it("holds through pause, and a restart of the agent ends the wait", async () => {
    const t = setup([inAnHour]);
    await t.say("Plan it");
    t.orchestrator.pause("lead");
    t.orchestrator.resume("lead");
    expect(t.lead().activity).toMatch(/^Rate limited/);
    await t.say("Hello");
    expect(t.prompts).toHaveLength(1);

    t.orchestrator.restart("lead");
    await t.orchestrator.whenIdle();
    expect(t.prompts).toHaveLength(2);
    expect(t.pending()).toBe(0);
  });

  it("stays paused when the limit resets while paused", async () => {
    const t = setup([inAnHour]);
    await t.say("Plan it");
    t.orchestrator.pause("lead");
    t.advance(HOUR);
    await t.orchestrator.whenIdle();
    expect(t.prompts).toHaveLength(1);
    t.orchestrator.resume("lead");
    await t.orchestrator.whenIdle();
    expect(t.prompts[1]).toContain("The rate limit has reset");
  });

  it("picks the wait up again after a stop or a Cubicle restart", async () => {
    const first = setup([inAnHour]);
    await first.say("Plan it");
    first.orchestrator.stop();
    expect(first.pending()).toBe(0);

    const saved = first.store.snapshot();
    const store = Store.load(initialState("repo", 1, true), { load: () => saved, save: () => {}, append: () => {} });
    const second = setup([], store);
    expect(second.orchestrator.isRateLimited("lead")).toBe(true);
    second.advance(HOUR);
    await second.orchestrator.whenIdle();
    expect(second.prompts).toHaveLength(1);
  });

  it("leaves an ordinary error as it was", async () => {
    const t = setup(["error"]);
    await t.say("Plan it");
    expect(t.lead().status).toBe("error");
    expect(t.pending()).toBe(0);
    expect(t.items()).toEqual([]);
  });

  it("keeps saying when it resumes after a waiting plan card is closed", async () => {
    const t = setup([inAnHour]);
    await t.say("Plan it");
    const task = t.store.addTask("Add dark mode", "A dark theme", []);
    t.store.updateTask(task.id, { awaitingApproval: true });
    t.store.updateAgent("lead", { status: "waiting" }); // as when the plan card is up
    new ToolHost(t.store, new MemoryWorkspace(), () => undefined).startWaitingPlan();
    expect(t.lead().status).toBe("idle");
    expect(t.lead().activity).toMatch(/^Rate limited: resumes /);
  });

  it("asks about the limit even when an open question only mentions rate limits", async () => {
    const t = setup([{}]);
    t.store.addActionItem("lead", "The GitHub API rate limit blocks gh pr view. What should I do?");
    await t.say("Plan it");
    expect(t.items().filter((i) => i.answer === null)).toHaveLength(2);
  });

  it("still shows a waiting agent with an open question as waiting for you", async () => {
    const t = setup([inAnHour]);
    t.store.addActionItem("lead", "Which database?");
    await t.say("Plan it");
    expect(t.lead()).toMatchObject({ status: "waiting", rateLimitedUntil: START + HOUR });
  });

  it("re-sends the task after a compaction again when the turn that carried it was limited", async () => {
    const time = fakeClock();
    const store = Store.load(initialState("repo", 1, true), null);
    const task = store.addTask("Add search", "Details.");
    store.updateAgent("lead", { taskId: task.id });
    const prompts: string[] = [];
    const turns: AgentEvent[][] = [[{ type: "compaction" }], [{ type: "error", message: "Nope", rateLimit: inAnHour }], []];
    const runtime: AgentRuntime = {
      name: "limited",
      async *runTurn(request: TurnRequest) {
        prompts.push(request.prompt);
        yield* turns.shift() ?? [];
        yield { type: "done", costUsd: 0, summary: null };
      },
    };
    const orchestrator = new Orchestrator(store, runtime, new MemoryWorkspace(), {
      turnBudgetUsd: 1,
      agentBudgetUsd: 5,
      mcpUrl: () => "",
      mcpToken: () => "",
      clock: time.clock,
      reground: async () => "Your task again",
    });
    orchestrator.start();
    for (const text of ["One", "Two"]) {
      orchestrator.notify("lead", "human", text);
      await orchestrator.whenIdle();
    }
    expect(prompts[1]).toContain("Your task again");
    time.advance(HOUR);
    await orchestrator.whenIdle();
    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toContain("Your task again");
    orchestrator.stop();
  });

  it("can be reported by the scripted team", async () => {
    const runtime = new ScriptedRuntime({ store: Store.load(initialState("repo", 1, true), null), tools: () => null!, workspace: new MemoryWorkspace(), stepMs: 0, now: () => START });
    const request = { agent: { id: "lead", role: "lead", turns: 0 }, prompt: "From human:\nsimulate a rate limit", signal: new AbortController().signal };
    const events = [];
    for await (const event of runtime.runTurn(request as unknown as TurnRequest)) events.push(event);
    // The turn ends on the limit; the context figures the scripted team reports after every turn may follow.
    const ended = events.filter((e) => e.type !== "context" && e.type !== "context_window");
    expect(ended).toMatchObject([{ type: "error", rateLimit: { resetsAt: START + 30_000 } }]);
  });

  it("defaults the cap to 6 hours", () => {
    expect(configSchema.parse({}).rateLimitMaxWaitHours).toBe(6);
    expect(configSchema.parse({ rateLimitMaxWaitHours: 2 }).rateLimitMaxWaitHours).toBe(2);
  });
});
