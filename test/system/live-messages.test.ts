// Messages to agents with the scripted team: straight into a running turn when
// they're busy (Sent → Seen), into the inbox when they're free (Waiting → Seen).
import { afterEach, describe, expect, it, vi } from "vitest";
import type { App } from "../../src/server/app.js";
import { demoApp } from "../helpers.js";

let app: App;
afterEach(() => app.close());

describe("messages to a busy agent", () => {
  it("reach a working agent mid-turn and show Sent, then Seen", async () => {
    app = await demoApp({ stepMs: 15 });
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    tools.humanMessage("Polish the store before launch: dark mode, a shipping estimate, and cart tests.");
    await vi.waitFor(() => expect(store.agent("ada")!.status).toBe("working"), { timeout: 5000, interval: 5 });

    tools.humanMessage("Use our brand purple for the toggle.", "ada");
    const sent = store.snapshot().messages.at(-1)!;
    expect(sent).toMatchObject({ from: "human", to: "ada", delivery: "live" });
    await vi.waitFor(() => expect(store.message(sent.id)!.delivery).toBe("seen"), { timeout: 5000, interval: 5 });
    expect(store.snapshot().log.some((l) => l.agentId === "ada" && l.text === "Got your message. Noted, carrying on!")).toBe(true);
    await orchestrator.whenIdle();
  });

  it("wait in a free agent's inbox, then are seen when their turn starts", async () => {
    app = await demoApp();
    const { store, tools, orchestrator } = app;
    orchestrator.start();
    orchestrator.pause("linus");
    tools.humanMessage("Hi Linus", "linus");
    const msg = store.snapshot().messages.at(-1)!;
    expect(store.message(msg.id)!.delivery).toBe("waiting");
    orchestrator.resume("linus");
    await orchestrator.whenIdle();
    expect(store.message(msg.id)!.delivery).toBe("seen");
  });
});
