// The team's plan as Markdown: every task by status, with its worker, branch,
// PR and what it waits for. Written to .cubicle/plan.md on every change, so
// the plan can be read, shared or committed. Pure, so it's unit-tested.
import { TASK_COLUMNS, type TeamState } from "../../shared/types.js";

export function planMarkdown(state: Pick<TeamState, "repoName" | "agents" | "tasks">): string {
  const name = (id: string | null) => (id ? (state.agents.find((a) => a.id === id)?.name ?? id) : null);
  const title = (id: string) => state.tasks.find((t) => t.id === id)?.title ?? id;
  const lines = [`# Plan for ${state.repoName}`, "", "_Kept up to date by Cubicle. One task, one branch, one pull request._", ""];
  if (state.tasks.length === 0) lines.push("No tasks yet.", "");
  for (const col of TASK_COLUMNS) {
    const tasks = state.tasks.filter((t) => t.status === col.status);
    if (tasks.length === 0) continue;
    lines.push(`## ${col.label} (${tasks.length})`, "");
    for (const t of tasks) {
      const bits = [
        name(t.assigneeId),
        t.branch ? "`" + t.branch + "`" : null,
        t.prUrl ? `[PR](${t.prUrl})` : null,
        t.pr?.ready ? "ready to merge" : null,
        t.dependsOn?.length ? `waits for ${t.dependsOn.map((d) => `"${title(d)}"`).join(", ")}` : null,
      ].filter(Boolean);
      lines.push(`- [${t.status === "done" ? "x" : " "}] **${t.title}**${bits.length ? ` · ${bits.join(" · ")}` : ""}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
