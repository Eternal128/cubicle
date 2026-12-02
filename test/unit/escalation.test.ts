import { describe, expect, it } from "vitest";
import {
  ESCALATION_FOLLOW_UP,
  ESCALATION_SEND_BACK,
  ESCALATION_SHIP,
  MAX_SEND_BACKS,
  escalationOptions,
  escalationQuestion,
  escalationReason,
  outsideFindings,
  readEscalationAnswer,
  toFix,
} from "../../src/server/core/escalation.js";
import type { ReviewFinding } from "../../src/shared/types.js";

const inTask: ReviewFinding = { severity: "required", axis: "readability", file: "src/search.ts", issue: "The heading isn't trimmed.", fix: "Trim it." };
const outside: ReviewFinding = {
  severity: "critical",
  axis: "security",
  file: "src/invoices.ts",
  issue: "Invoices are served to anyone, signed in or not.",
  fix: "Check the session.",
  outsideTask: true,
};
const nit: ReviewFinding = { severity: "nit", axis: "readability", file: "src/search.ts", issue: "`q` could be `query`.", outsideTask: true };

describe("which findings the builder fixes", () => {
  it("splits blocking findings into the task's and the ones outside it, leaving suggestions out of both", () => {
    expect(toFix([inTask, outside, nit])).toEqual([inTask]);
    expect(outsideFindings([inTask, outside, nit])).toEqual([outside]);
  });
});

describe("when a request for changes goes to the human", () => {
  it("never for an approval", () => {
    expect(escalationReason({ approved: true, findings: [nit], changesAsked: 9 })).toBeNull();
  });

  it("goes back to the builder for the first rounds", () => {
    for (let round = 1; round <= MAX_SEND_BACKS; round++) expect(escalationReason({ approved: false, findings: [inTask], changesAsked: round })).toBeNull();
  });

  it("asks the human on the round after that", () => {
    expect(escalationReason({ approved: false, findings: [inTask], changesAsked: MAX_SEND_BACKS + 1 })).toBe("repeated");
  });

  it("asks the human at once when everything blocking is outside the task", () => {
    expect(escalationReason({ approved: false, findings: [outside, nit], changesAsked: 1 })).toBe("outside");
  });

  it("still sends back the task's own problems when some are outside it", () => {
    expect(escalationReason({ approved: false, findings: [inTask, outside], changesAsked: 1 })).toBeNull();
  });
});

describe("the question", () => {
  it("says who disagrees, how many times, and what about", () => {
    const q = escalationQuestion({ reason: "repeated", checker: "Edsger", gate: "review", builder: "Ada", title: "Search", review: { findings: [inTask, nit], changesAsked: 3 } });
    expect(q).toBe(
      'Edsger (Review) has asked Ada for changes to "Search" 3 times, and still isn\'t satisfied. What now?\n' +
        "- required · readability · src/search.ts: The heading isn't trimmed. Fix: Trim it.",
    );
  });

  it("lists the problems outside the task, and says they didn't go back", () => {
    const q = escalationQuestion({ reason: "outside", checker: "Radia", gate: "security", builder: "Linus", title: "Invoices", review: { findings: [outside], changesAsked: 1 } });
    expect(q).toMatch(/^Radia \(Security\) found a problem in "Invoices" that is outside this task, so it didn't go back to Linus\. What now\?\n- critical · security · src\/invoices\.ts/);
  });

  it("shows three findings at most", () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ ...inTask, file: `src/f${i}.ts` }));
    const q = escalationQuestion({ reason: "repeated", checker: "Edsger", gate: "review", builder: "Ada", title: "Search", review: { findings: many, changesAsked: 3 } });
    expect(q.split("\n")).toHaveLength(5);
    expect(q).toMatch(/- and 2 more$/);
  });

  it("offers the three answers, recommending a follow-up for problems outside the task", () => {
    expect(escalationOptions("outside", "Linus", "Dr. Deadline").map((o) => [o.label, o.recommended ?? false])).toEqual([
      [ESCALATION_SHIP, false],
      [ESCALATION_SEND_BACK, false],
      [ESCALATION_FOLLOW_UP, true],
    ]);
    expect(escalationOptions("repeated", "Ada", "Dr. Deadline").some((o) => o.recommended)).toBe(false);
    expect(escalationOptions("repeated", "Ada", "Dr. Deadline")[1]!.description).toBe("Ada has one more go at it");
  });
});

describe("reading the answer", () => {
  it.each([
    [ESCALATION_SHIP, "ship"],
    ["ship it!", "ship"],
    ["Accept", "ship"],
    [ESCALATION_FOLLOW_UP, "follow_up"],
    ["follow-up", "follow_up"],
    ["Later.", "follow_up"],
    [ESCALATION_SEND_BACK, "send_back"],
    ["Trim the heading, the reviewer is right", "send_back"],
  ])("%s → %s", (answer, read) => {
    expect(readEscalationAnswer(answer)).toBe(read);
  });
});
