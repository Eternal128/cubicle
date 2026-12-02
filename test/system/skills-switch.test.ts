// The agentSkills switch, end to end with the scripted team: with skills on,
// agents load them as they start work; with them off, nobody does, and the
// team still gets the job done.
import { afterEach, describe, expect, it } from "vitest";
import type { App } from "../../src/server/app.js";
import { demoApp } from "../helpers.js";

let app: App | null = null;
afterEach(() => app?.close());

async function runTeam(agentSkills: boolean) {
  app = await demoApp({ agentSkills });
  const { store, tools, orchestrator } = app;
  orchestrator.start();
  tools.humanMessage("Add a dark mode toggle.");
  await orchestrator.whenIdle();
  const loads = store.snapshot().log.filter((e) => e.kind === "tool" && /^Reading the .+ skill$/.test(e.text));
  return { loads, tasks: store.tasks(), agents: store.agents() };
}

describe("turning agents' skills on and off", () => {
  it("has agents load their skills when they're on", async () => {
    const { loads, agents } = await runTeam(true);
    const who = new Set(loads.map((e) => agents.find((a) => a.id === e.agentId)?.role));
    expect(who.has("lead")).toBe(true);
    expect(who.has("worker")).toBe(true);
    expect(loads.some((e) => e.text === "Reading the planning and task breakdown skill")).toBe(true);
  });

  it("has nobody load a skill when they're off, and the work ends the same way", async () => {
    const on = (await runTeam(true)).tasks.map((t) => [t.title, t.status]);
    app?.close();
    const { loads, tasks } = await runTeam(false);
    expect(loads).toEqual([]);
    expect(tasks.some((t) => t.status === "review")).toBe(true);
    expect(tasks.map((t) => [t.title, t.status])).toEqual(on);
  });
});
