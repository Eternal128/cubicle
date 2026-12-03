// Tickets: one branch the human named, built by several workers at once.
// Each part is a task of its own, built on a private branch and folded into
// the ticket's branch when it's done. Once every part is in, the ticket gets
// one spec and one build report made from its parts, and goes through checks
// and review like any task. Pure, so the browser demo runs the same rules.
import type { BuildReport, Task, TaskSpec } from "../../shared/types.js";

/** The ticket's title: the request's first line, short enough for a card and a PR title. */
export function ticketTitle(request: string): string {
  const first = request.trim().split("\n")[0]!.trim();
  return first.length <= 80 ? first : `${first.slice(0, 79).trimEnd()}…`;
}

/** The parts of a ticket, oldest first. */
export function partsOf(ticketId: string, tasks: Task[]): Task[] {
  return tasks.filter((t) => t.partOf === ticketId).sort((a, b) => a.createdAt - b.createdAt);
}

/** "2 of 3 parts in". */
export function ticketProgress(parts: Task[]): string {
  const folded = parts.filter((p) => p.status === "done").length;
  return `${folded} of ${parts.length} part${parts.length === 1 ? "" : "s"} in`;
}

/**
 * Every part is folded in. The lead may still be planning more parts, so the
 * caller also waits until the lead is between turns with no mail.
 */
export function ticketReady(parts: Task[]): boolean {
  return parts.length > 0 && parts.every((p) => p.status === "done");
}

/**
 * The ticket's spec, made from its parts': every acceptance criterion, named
 * after its part so the checkers and the human see where it came from. High
 * risk if any part is.
 */
export function ticketSpec(request: string, parts: Task[]): TaskSpec {
  const specs = parts.flatMap((p) => (p.spec ? [{ title: p.title, spec: p.spec }] : []));
  const high = specs.some((s) => s.spec.risk === "high");
  const raised = specs.flatMap((s) => (s.spec.raisedBecause ? [`${s.title}: ${s.spec.raisedBecause}`] : []));
  return {
    goal: ticketTitle(request),
    acceptance: specs.flatMap((s) => s.spec.acceptance.map((a) => `${s.title}: ${a}`)),
    edgeCases: specs.flatMap((s) => s.spec.edgeCases.map((e) => `${s.title}: ${e}`)),
    risk: high ? "high" : "low",
    riskReasons: [...new Set(specs.flatMap((s) => s.spec.riskReasons))],
    files: [...new Set(specs.flatMap((s) => s.spec.files))],
    rules: [...new Set(specs.flatMap((s) => s.spec.rules))],
    ...(raised.length > 0 ? { raisedBecause: raised.join(" ") } : {}),
  };
}

/**
 * The ticket's build report, from its parts' handoffs, numbered to match
 * ticketSpec(): part 1's criteria first, then part 2's, and so on.
 */
export function ticketBuild(parts: Task[]): BuildReport {
  let offset = 0;
  const criteria: BuildReport["criteria"] = [];
  for (const part of parts) {
    if (!part.spec) continue;
    for (const c of part.build?.criteria ?? []) criteria.push({ ...c, criterion: c.criterion + offset });
    offset += part.spec.acceptance.length;
  }
  const commands = [...new Set(parts.flatMap((p) => p.build?.tested.commands ?? []))];
  const skips = parts.flatMap((p) => (p.build?.tested.skipReason ? [`${p.title}: ${p.build.tested.skipReason}`] : []));
  return {
    summary: ["Built in parts, each folded into this branch:", ...parts.map((p) => `- ${p.title}`)].join("\n"),
    tested: { commands, ...(commands.length === 0 && skips.length > 0 ? { skipReason: skips.join(" ") } : {}) },
    criteria,
  };
}

/** Who answers for the ticket after it's assembled (checks, review feedback): whoever folded the last part in. */
export function ticketOwner(parts: Task[]): string | null {
  return [...parts].filter((p) => p.status === "done" && p.assigneeId).sort((a, b) => (b.foldedNo ?? 0) - (a.foldedNo ?? 0))[0]?.assigneeId ?? null;
}
