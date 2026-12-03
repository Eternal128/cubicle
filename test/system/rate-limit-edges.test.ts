// Edge cases of waiting out a rate limit, on an injected clock.
import { describe, expect, it } from "vitest";
import { type Clock, Orchestrator } from "../../src/server/core/orchestrator.js";
import { Store } from "../../src/server/core/store.js";
import { initialState } from "../../src/server/core/team.js";
import { ToolHost } from "../../src/server/core/tool-host.js";
import type { AgentRuntime, RateLimit, TurnRequest } from "../../src/server/runtime/types.js";
import { MemoryWorkspace } from "../../src/server/workspace/memory.js";

const HOUR = 3_600_000;
const START = 1_800_000_000_000;

function setup(limits: RateLimit[], options: { capHours?: number; duringTurn?: (store: Store) => void; planApproval?: boolean } = {}) {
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
  const store = Store.load(initialState("repo", 1, true), null);
  const workspace = new MemoryWorkspace();
  const prompts: string[] = [];
  const runtime: AgentRuntime = {
    name: "limited",
    async *runTurn(request: TurnRequest) {
      prompts.push(request.prompt);
      const rateLimit = limits.shift();
      if (rateLimit) {
        options.duringTurn?.(store);
        yield { type: "error", message: "Nope", rateLimit };
      }
      yield { type: "done", costUsd: 0, summary: null };
    },
  };
  const host = options.planApproval ? new ToolHost(store, workspace, () => undefined, { approvePlans: () => true }) : null;
  const orchestrator = new Orchestrator(store, runtime, workspace, {
    turnBudgetUsd: 1,
    agentBudgetUsd: 5,
    mcpUrl: () => "",
    mcpToken: () => "",
    clock,
    rateLimitMaxWaitHours: options.capHours,
    ...(host ? { afterTurn: (id: string) => host.afterTurn(id) } : {}),
  });
  orchestrator.start();
  const run = async (action: () => void) => {
    action();
    await orchestrator.whenIdle();
  };
  const advance = (ms: number) =>
    run(() => {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      for (const t of due) t.fn();
    });
  const say = (text: string) => run(() => orchestrator.notify("lead", "human", text));
  return { store, prompts, say, advance, lead: () => store.agent("lead")!, items: () => store.snapshot().actionItems };
}

const resetIn = (ms: number): RateLimit => ({ resetsAt: (START + ms) / 1000 });

describe("rate limit edges", () => {
  it("does not retry at once when the reset time is already past", async () => {
    const t = setup([resetIn(-HOUR)]);
    await t.say("Plan it");
    expect(t.prompts).toHaveLength(1);
    await t.advance(59_999);
    expect(t.prompts).toHaveLength(1);
    await t.advance(1);
    expect(t.prompts).toHaveLength(2);
  });

  it("waits for a reset exactly at a configured cap", async () => {
    const t = setup([resetIn(2 * HOUR)], { capHours: 2 });
    await t.say("Plan it");
    expect(t.lead().rateLimitedUntil).toBe(START + 2 * HOUR);
    expect(t.items()).toEqual([]);
  });

  it("asks for a reset one second past a configured cap", async () => {
    const t = setup([resetIn(2 * HOUR + 1000)], { capHours: 2 });
    await t.say("Plan it");
    expect(t.lead().rateLimitedUntil ?? null).toBeNull();
    expect(t.items()).toHaveLength(1);
  });

  it("still says when it will resume after a plan is shown at the end of the limited turn", async () => {
    const t = setup([resetIn(HOUR)], {
      planApproval: true,
      duringTurn: (store) => void store.addTask("Add dark mode", "A dark theme", [], undefined, true),
    });
    // The lead planned a task, then hit the limit before the turn ended.
    const add = t.store.addTask.bind(t.store);
    t.store.addTask = (...args) => t.store.updateTask(add(...args).id, { awaitingApproval: true });
    await t.say("Plan it");
    expect(t.items().some((i) => i.plan)).toBe(true);
    expect(t.lead().activity).toMatch(/^Rate limited: resumes /);
  });
});
