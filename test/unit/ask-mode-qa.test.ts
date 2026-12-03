// QA: Ask / Build mode, the parts that need no server: the body schema, the prompts, saved state.
import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import { askNote, turnPrompt } from "../../src/server/core/prompts.js";
import { liveMessage } from "../../src/server/core/orchestrator.js";
import { ASK_REFUSAL } from "../../src/server/core/tool-host.js";
import { humanRequests } from "../../src/server/runtime/scripted.js";
import { messageMode, sendMessageBody } from "../../src/shared/schemas.js";

const state = initialState("acme", 2, false);
const lead = state.agents[0]!;
const ada = state.agents[1]!;

describe("sendMessageBody mode", () => {
  it("accepts ask and build", () => {
    expect(sendMessageBody.parse({ text: "hi", mode: "ask" }).mode).toBe("ask");
    expect(sendMessageBody.parse({ text: "hi", mode: "build" }).mode).toBe("build");
  });

  it("leaves mode undefined when the body has none (today's callers)", () => {
    const body = sendMessageBody.parse({ text: "hi" });
    expect(body.mode).toBeUndefined();
    expect("mode" in body).toBe(false);
  });

  it.each([["chat"], [""], ["ASK"], [null], [1], [true]])("rejects mode %j", (mode) => {
    expect(sendMessageBody.safeParse({ text: "hi", mode }).success).toBe(false);
  });

  it("still accepts `to` and `branch` bodies as before", () => {
    expect(sendMessageBody.safeParse({ text: "hi", to: "ada" }).success).toBe(true);
    expect(sendMessageBody.safeParse({ text: "T", branch: "feat/x" }).success).toBe(true);
  });

  it("exposes only ask and build", () => {
    expect(messageMode.options).toEqual(["ask", "build"]);
  });
});

describe("Ask prompts", () => {
  it("marks an Ask message to the lead as a question to answer with send_message", () => {
    const prompt = turnPrompt(lead, [{ from: "human", text: "How long?", mode: "ask" }]);
    expect(prompt).toContain("From human (Ask mode");
    expect(prompt).toContain("send_message");
    expect(prompt).toContain("How long?");
  });

  it("leaves Build and mode-less messages exactly as before", () => {
    const plain = turnPrompt(lead, [{ from: "human", text: "Add dark mode" }]);
    expect(plain).toContain("From human:\nAdd dark mode");
    expect(turnPrompt(lead, [{ from: "human", text: "Add dark mode", mode: "build" }])).toBe(plain);
    expect(askNote("lead", "build")).toBeNull();
    expect(askNote("lead", undefined)).toBeNull();
  });

  it("marks only the Ask message when the inbox is mixed", () => {
    const prompt = turnPrompt(lead, [
      { from: "human", text: "How long?", mode: "ask" },
      { from: "human", text: "Build it", mode: "build" },
    ]);
    expect(prompt).toContain("From human (Ask mode");
    expect(prompt).toContain("From human:\nBuild it");
  });

  it("tells a worker it's a question without the planning words", () => {
    const note = askNote(ada.role, "ask");
    expect(note).toContain("Ask mode");
    expect(note).not.toMatch(/plan/i);
    expect(turnPrompt(ada, [{ from: "human", text: "What does X do?", mode: "ask" }])).toContain("From human (Ask mode");
  });

  it("marks an Ask message that arrives mid-turn", () => {
    expect(liveMessage("human", "How long?", askNote("lead", "ask"))).toContain("Ask mode");
    expect(liveMessage("human", "Go")).toBe(liveMessage("human", "Go", null));
    expect(liveMessage("human", "Go")).not.toContain("Ask mode");
  });

  it("hides an Ask message from the scripted lead's request reader, so it can't be planned", () => {
    const prompt = turnPrompt(lead, [{ from: "human", text: "Polish the store and add tests.", mode: "ask" }]);
    expect(humanRequests(prompt)).toEqual([]);
    const mixed = turnPrompt(lead, [
      { from: "human", text: "Polish the store and add tests.", mode: "ask" },
      { from: "human", text: "Add dark mode" },
    ]);
    expect(humanRequests(mixed).join(" ")).toContain("dark mode");
    expect(humanRequests(mixed).join(" ")).not.toContain("Polish");
  });

  it("decides by the mode, never by the words: a question mark in a Build message still builds", () => {
    const prompt = turnPrompt(lead, [{ from: "human", text: "Can you add dark mode?", mode: "build" }]);
    expect(prompt).not.toContain("Ask mode");
    expect(humanRequests(prompt).join(" ")).toContain("dark mode");
  });
});

describe("Ask refusal sentence", () => {
  it("says what to do instead, in a plain sentence", () => {
    expect(ASK_REFUSAL).toBe("This was a question (Ask mode): answer it with send_message. Ask the human to resend it in Build mode if they want it built.");
  });
});
