// The roles that check a build after it's made, in the order they check it:
// QA tests it, the auditors read it (security, accessibility, performance),
// and the code reviewer has the last word before it reaches you. Each is an
// optional hire with its own room in the office. Pure data, shared by the
// server and the UI.
import type { CheckGate } from "./types.js";

export type CheckerRole = "qa" | "security" | "accessibility" | "performance" | "reviewer";
/** The checks done by reading (everything but QA): their verdict goes through submit_review. */
export type AuditGate = Exclude<CheckGate, "qa">;
export type AuditorRole = Exclude<CheckerRole, "qa">;

export interface Checker {
  role: CheckerRole;
  gate: CheckGate;
  /** The default name, after a computing pioneer. */
  name: string;
  /** The short tag on their name in the office. */
  tag: string;
  title: string;
  /** The role in a sentence, article and all: "a QA tester", "an accessibility auditor". */
  a: string;
  /** Their room in the office. */
  room: string;
  /** What the room's plate says they do, short enough for the narrowest room. */
  plate: string;
  /** What they do, in one line (the agent drawer). */
  does: string;
  /** Which tasks reach them. */
  when: string;
}

export const CHECKERS: readonly Checker[] = [
  {
    role: "qa",
    gate: "qa",
    name: "Margaret",
    tag: "QA",
    title: "QA tester",
    a: "a QA tester",
    room: "QA lab",
    plate: "Tests every build",
    does: "writes tests against each spec and runs the suite",
    when: "Every finished task goes to QA first: they write tests against its spec (edge cases too), and Cubicle runs your test command itself before the task reaches you. Builders can't change QA's tests.",
  },
  {
    role: "security",
    gate: "security",
    name: "Radia",
    tag: "Security",
    title: "Security auditor",
    a: "a security auditor",
    room: "Security office",
    plate: "Reads risky changes",
    does: "looks for holes an attacker could use in high-risk changes",
    when: "High-risk tasks (sign-in, payments, data, secrets, infrastructure, public APIs) go to security after QA. They start from where untrusted data comes in and look for holes someone could really use. Auditors read; they never edit.",
  },
  {
    role: "accessibility",
    gate: "accessibility",
    name: "Vint",
    tag: "A11y",
    title: "Accessibility auditor",
    a: "an accessibility auditor",
    room: "Accessibility",
    plate: "Reads UI changes",
    does: "checks UI changes against WCAG: keyboard, screen readers, contrast",
    when: "Tasks that change the UI go to accessibility: keyboard use, screen readers, contrast and forms, each finding tied to a WCAG criterion. Auditors read; they never edit.",
  },
  {
    role: "performance",
    gate: "performance",
    name: "Donald",
    tag: "Perf",
    title: "Performance auditor",
    a: "a performance auditor",
    room: "Performance lab",
    plate: "Reads for speed",
    does: "checks changes that could slow things down, without inventing numbers",
    when: "Tasks that could slow things down (loading, rendering, queries, bundles, caching) go to performance. They read the code for what's likely slow and never claim a number they didn't measure. Auditors read; they never edit.",
  },
  {
    role: "reviewer",
    gate: "review",
    name: "Edsger",
    tag: "Review",
    title: "Code reviewer",
    a: "a code reviewer",
    room: "Review room",
    plate: "Reads every change",
    does: "reads each change against its spec, approves or asks for changes",
    when: "Every task gets a code review last: correctness, readability, architecture, security and performance, against its spec. The reviewer approves it or sends it back with what must change. They read but never edit, and only you merge.",
  },
];

export const CHECKER_ROLES: readonly CheckerRole[] = CHECKERS.map((c) => c.role);

export function isChecker(role: string): role is CheckerRole {
  return (CHECKER_ROLES as readonly string[]).includes(role);
}

export function isAuditor(role: string): role is AuditorRole {
  return isChecker(role) && role !== "qa";
}

export function checker(role: CheckerRole): Checker {
  return CHECKERS.find((c) => c.role === role)!;
}

/** The role in the middle of a sentence: "QA tester", "accessibility auditor". */
export function noun(c: Checker): string {
  return c.a.replace(/^an? /, "");
}

export function checkerForGate(gate: CheckGate): Checker {
  return CHECKERS.find((c) => c.gate === gate)!;
}

/** The checks in the order a task goes through them. */
export const GATE_ORDER: readonly CheckGate[] = CHECKERS.map((c) => c.gate);
