# 016: Cost per task

**Status:** Proposed (bet)

## Context
Cubicle tracked spend per agent and per session, but not per piece of work. The question a team asks before adopting agents is "what does a PR cost?", and nothing in Cubicle could answer it.

## Decision
- **Each worker turn counts toward a task.** When a turn ends, Claude Code reports its cost. Cubicle adds it, and one turn, to the task the worker was on **when the turn began**. By the time the cost arrives, opening the PR has often freed the worker, so the task at the end of the turn would be wrong. A turn that began on no task counts toward the task the worker picked up. The lead's turns are planning and coordination, not any one task.
- **Each task records when work started** (first In progress) **and when it was done.** Both are stamped in `Store.updateTask`, the one place status changes.
- **The costs panel** opens from the spend in the top bar (or <kbd>$</kbd>):
  - the total, the average per merged PR, and planning and coordination (whatever isn't on a task);
  - by task: who, turns, time taken, cost;
  - by agent: spend against the per-agent budget.
  It's a pure summary of the team state (`web/data/costs.ts`).

## Alternatives
- **Split a turn's cost across every task it touched.** More exact for a turn that finishes one task and starts the next, but Claude Code reports one cost per turn, and any split would be a guess.
- **Ask the agent what it worked on.** Against [ADR 012](012-checked-handoffs.md): numbers come from facts, not an agent's say-so.

## Consequences
Every task shows what it cost and how long it took, and "per merged PR" is a number you can quote. Limits:
- A turn spanning two tasks counts wholly toward the first.
- Tasks created before this change show $0.00 and no time.
- Time counts from first In progress, so waiting in the backlog isn't included.
