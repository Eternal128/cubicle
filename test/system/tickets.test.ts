// Tickets: one branch the human names, built in parts by several workers at
// once, folded together, and shipped as one pull request. Through the real
// tool host and orchestrator, with the in-memory repo and the scripted team.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../../src/server/app.js";
import type { MemoryWorkspace } from "../../src/server/workspace/memory.js";
import { demoApp } from "../helpers.js";

let app: App;
let ws: MemoryWorkspace;
beforeEach(async () => {
  app = await demoApp();
  ws = app.workspace as MemoryWorkspace;
});
afterEach(() => app.close());

const BRANCH = "feature/PROJ-12-polish-the-store";
const spec = (acceptance: string[]) => ({ description: "Context.", goal: "Do the thing", acceptance, risk: "low" as const });
const handoff = (n: number) => ({
  title: "Done",
  body: "Built it.",
  tested: { commands: ["npm test"] },
  criteria: Array.from({ length: n }, (_, i) => ({ criterion: i + 1, met: true, evidence: "a test" })),
});

describe("a ticket, end to end with the scripted team", () => {
  it("builds the parts at the same time, folds them into the named branch, and opens one PR", async () => {
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    await tools.startTicket("PROJ-12: Polish the store before launch: dark mode, a shipping estimate, and cart tests.", BRANCH);
    await orchestrator.whenIdle();
    for (let open = store.snapshot().actionItems.find((i) => i.answer === null); open; open = store.snapshot().actionItems.find((i) => i.answer === null)) {
      tools.answer(open.id, open.options?.[0]?.label ?? "Yes");
      await orchestrator.whenIdle();
    }

    const ticket = store.tasks().find((t) => t.ticket)!;
    const parts = store.tasks().filter((t) => t.partOf === ticket.id);
    expect(ticket.branch).toBe(BRANCH);
    expect(parts).toHaveLength(3);
    // Both workers built parts, each on a private branch that's never pushed.
    expect(new Set(parts.map((p) => p.assigneeId)).size).toBe(2);
    expect(parts.every((p) => p.status === "done" && p.branch!.startsWith(`cubicle/${ticket.id}/`) && p.prUrl === null)).toBe(true);

    // One pull request, from the named branch, holding every part.
    expect([...ws.pullRequests.values()].map((pr) => pr.branch)).toEqual([BRANCH]);
    expect(ticket.status).toBe("review");
    expect(ticket.prUrl).toBeTruthy();
    const folds = ws.commits.get(BRANCH)!.filter((m) => m.startsWith("Fold "));
    expect(folds).toHaveLength(3);
    // The ticket's spec is every part's criteria, and the PR says how each was met.
    expect(ticket.spec!.acceptance).toHaveLength(parts.reduce((n, p) => n + p.spec!.acceptance.length, 0));
    expect(ticket.build!.criteria.map((c) => c.criterion)).toEqual(ticket.spec!.acceptance.map((_, i) => i + 1));
    // It went through the checks as a whole.
    expect(ticket.checks!.find((c) => c.gate === "qa")?.status).toBe("passed");

    // You merge it: the ticket is done, and the team is free for the next one.
    ws.merge(ticket.prUrl!);
    await tools.syncPullRequests();
    await orchestrator.whenIdle();
    expect(store.task(ticket.id)!.status).toBe("done");
    expect(tools.openTicket()).toBeUndefined();
  });
});

describe("starting a ticket", () => {
  it("refuses a branch Cubicle never works on, or one git doesn't accept", async () => {
    await expect(app.tools.startTicket("Do it", "main")).rejects.toThrow(/never works on/);
    await expect(app.tools.startTicket("Do it", "feature/a b")).rejects.toThrow(/characters git doesn't allow/);
    await expect(app.tools.startTicket("Do it", "cubicle/x")).rejects.toThrow(/where Cubicle builds the parts/);
    expect(app.store.tasks()).toHaveLength(0);
  });

  it("refuses a branch checked out in your own copy", async () => {
    ws.checkedOutHere.add(BRANCH);
    await expect(app.tools.startTicket("Do it", BRANCH)).rejects.toThrow(/checked out in your own copy/);
  });

  it("takes one ticket at a time", async () => {
    await app.tools.startTicket("First ticket", BRANCH);
    await expect(app.tools.startTicket("Second ticket", "feature/PROJ-13")).rejects.toThrow(/still on ticket "First ticket"/);
  });

  it("can't be dropped by the lead, though its parts can", async () => {
    const ticket = await app.tools.startTicket("PROJ-12: Add retry to uploads", BRANCH);
    expect(() => app.tools.dropTask("lead", { taskId: ticket.id })).toThrow(/the human's ticket/);
    expect(app.store.task(ticket.id)).toBeDefined();
    await app.tools.createTask("lead", { ...spec(["It retries"]), title: "Retry failed uploads" });
    const part = app.store.tasks().find((t) => t.partOf === ticket.id)!;
    expect(part).toBeDefined();
    expect(app.tools.dropTask("lead", { taskId: part.id })).toMatch(/^Dropped/);
    expect(app.store.task(part.id)).toBeUndefined();
  });

  it("won't take or link a GitHub issue while it's open, since a part can't close one", async () => {
    // Handed over before the ticket started: it stays handed over, unlinked.
    await app.tools.startIssue(14);
    await app.tools.startTicket("PROJ-12: Add retry to uploads", BRANCH);
    await expect(app.tools.startIssue(11)).rejects.toThrow(/Ticket "PROJ-12: Add retry to uploads" is open.*Hand it over once the ticket is merged/);
    await expect(app.tools.createTask("lead", { ...spec(["It retries"]), title: "Fix the cart", issue: 14 })).rejects.toThrow(/a part can't close an issue.*Create it without issue/);
    expect(app.store.handedIssues()).toEqual([14]);
    expect(app.store.tasks().filter((t) => t.partOf)).toHaveLength(0);
  });

  it("tells the lead to split it into parts", async () => {
    const ticket = await app.tools.startTicket("PROJ-12: Add retry to uploads", BRANCH);
    expect(ticket).toMatchObject({ title: "PROJ-12: Add retry to uploads", status: "backlog", ticket: true, branch: BRANCH });
    expect(app.store.snapshot().messages.at(-1)).toMatchObject({ from: "human", to: "lead", text: "PROJ-12: Add retry to uploads" });
  });
});

describe("building a ticket's parts", () => {
  async function twoParts() {
    const ticket = await app.tools.startTicket("PROJ-12: Retry uploads", BRANCH);
    await app.tools.createTask("lead", { ...spec(["Retries three times"]), title: "Retry in the client" });
    await app.tools.createTask("lead", { ...spec(["Shows a retry message", "Has a test"]), title: "Show the retry state" });
    const [a, b] = app.store.tasks().filter((t) => t.partOf === ticket.id);
    await app.tools.assignTask("lead", { taskId: a!.id, workerName: "Ada" });
    await app.tools.assignTask("lead", { taskId: b!.id, workerName: "Linus" });
    return { ticket, a: app.store.task(a!.id)!, b: app.store.task(b!.id)! };
  }

  it("makes every new task a part, and never assigns the ticket itself", async () => {
    const { ticket, a, b } = await twoParts();
    expect(a.branch).toBe(`cubicle/${ticket.id}/retry-in-the-client`);
    expect(b.branch).toBe(`cubicle/${ticket.id}/show-the-retry-state`);
    await expect(app.tools.assignTask("lead", { taskId: ticket.id, workerName: "Ada" })).rejects.toThrow(/is a ticket/);
  });

  it("folds each part in, and opens one PR when the last is in", async () => {
    const { ticket, a, b } = await twoParts();
    ws.commit(a.branch!, "Retry failed uploads");
    expect(await app.tools.openPullRequest("ada", handoff(1))).toMatch(/Folded your part into .*1 of 2 parts in/);
    expect(app.store.task(a.id)!.status).toBe("done");
    expect(app.store.task(ticket.id)!.status).toBe("backlog");
    expect(ws.pullRequests.size).toBe(0);

    ws.commit(b.branch!, "Show the retry state");
    expect(await app.tools.openPullRequest("linus", handoff(2))).toMatch(/That was the last part/);
    const done = app.store.task(ticket.id)!;
    expect(done.status).not.toBe("backlog");
    expect(done.assigneeId).toBe("linus"); // whoever folded the last part answers for it
    expect([...ws.pullRequests.values()].map((pr) => pr.branch)).toEqual([BRANCH]);
    expect(ws.commits.get(BRANCH)).toEqual(["Retry failed uploads", `Fold "Retry in the client" into ${BRANCH}`, "Show the retry state", `Fold "Show the retry state" into ${BRANCH}`]);
  });

  it("hands a conflicting part back with the ticket's branch merged in", async () => {
    const { a } = await twoParts();
    ws.commit(a.branch!, "Retry failed uploads");
    ws.conflictsOnFold.set(a.branch!, ["src/upload.ts"]);
    ws.conflictsOnMerge.set("Ada", ["src/upload.ts"]);
    await expect(app.tools.openPullRequest("ada", handoff(1))).rejects.toThrow(/conflicts with work another part already folded into .*src\/upload.ts.*Resolve them/s);
    expect(app.store.task(a.id)!.status).not.toBe("done");
    expect(ws.commits.get(BRANCH)).toEqual([]);

    // Resolved and committed: it folds in.
    ws.commit(a.branch!, "Resolve conflicts");
    await expect(app.tools.openPullRequest("ada", handoff(1))).resolves.toMatch(/Folded your part/);
  });

  it("checks a part like a pull request before folding it", async () => {
    const { a } = await twoParts();
    await expect(app.tools.openPullRequest("ada", handoff(1))).rejects.toThrow(/no commits on your part yet/);
    ws.commit(a.branch!, "Retry\n\nCo-Authored-By: Claude <noreply@anthropic.com>");
    await expect(app.tools.openPullRequest("ada", handoff(1))).rejects.toThrow(/AI attribution/);
    expect(ws.commits.get(BRANCH)).toEqual([]);
  });

  it("takes no new parts once the ticket is assembled", async () => {
    const { a, b } = await twoParts();
    ws.commit(a.branch!, "A");
    await app.tools.openPullRequest("ada", handoff(1));
    ws.commit(b.branch!, "B");
    await app.tools.openPullRequest("linus", handoff(2));
    await expect(app.tools.createTask("lead", { ...spec(["X"]), title: "One more thing" })).rejects.toThrow(/can't take new parts/);
  });
});

describe("a ticket whose pull request couldn't be opened", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** An office whose every-minute check the test turns by hand, with a ticket's only part folded in. */
  async function builtTicket(breakIt: (ws: MemoryWorkspace) => void) {
    await app.close();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    app = await demoApp({ checkers: [] });
    ws = app.workspace as MemoryWorkspace;
    const ticket = await app.tools.startTicket("PROJ-12: Retry uploads", BRANCH);
    await app.tools.createTask("lead", { ...spec(["It retries"]), title: "Retry uploads" });
    const part = app.store.tasks().find((t) => t.partOf === ticket.id)!;
    await app.tools.assignTask("lead", { taskId: part.id, workerName: "Ada" });
    ws.commit(part.branch!, "Retry", ["src/upload.ts"]);
    breakIt(ws);
    await app.tools.openPullRequest("ada", handoff(1));
    return app.store.task(ticket.id)!;
  }

  it("is tried again every minute, as the message says", async () => {
    const ticket = await builtTicket((on) => void vi.spyOn(on, "openPullRequest").mockRejectedValueOnce(new Error("The network is down.")));
    expect(ticket).toMatchObject({ status: "backlog", note: "Couldn't open its pull request: The network is down." });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ticket.status).toBe("review");
    expect(ticket.prUrl).toBeTruthy();
  });

  it("says so when git can't read its branch, and doesn't stop the other checks", async () => {
    const ticket = await builtTicket((on) => {
      const real = on.branchCommits.bind(on);
      let broken = true;
      vi.spyOn(on, "branchCommits").mockImplementation(async (branch, from) => {
        if (branch !== BRANCH || !broken) return real(branch, from);
        broken = false;
        throw new Error("git log failed.");
      });
    });
    expect(ticket).toMatchObject({ status: "backlog", note: "Couldn't open its pull request: git log failed." });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ticket.status).toBe("review");
  });
});
