# 016: Cost per task

**Status:** Proposed (bet)

## Context
Cubicle tracked spend per agent and per session, but not per piece of work. The question a team asks before adopting agents is "what does a PR cost?". Cubicle now records each task's cost (every builder and checker turn that held it, split by role, and saved on the task), but you could only see it on the PR comment or in `cubicle report`, not while the team works.

## Decision
- **Each task's cost is the one Cubicle already records.** A builder's or checker's turn counts toward the task it held **when the turn began**: by the time the cost arrives, opening the PR has often freed the worker, so the task at the end of the turn would be wrong. The lead's turns are planning and coordination, not any one task. A turn on a runtime with no price (Codex) marks the task's cost as unknown rather than adding $0.
- **Each task records when work started** (first In progress, Checks or Review, whichever comes first) **and when it was done.** Both are stamped in `Store.updateTask`, the one place status changes.
- **The costs panel** opens from the spend in the top bar (or <kbd>$</kbd>):
  - the total, the average per merged PR, and planning and coordination (whatever isn't on a task);
  - by task: who, turns, time taken, cost, and who spent it (hover the cost);
  - by agent: spend against the per-agent budget.
  It's a pure summary of the team state (`web/data/costs.ts`), and it loads on demand, so the office doesn't pay for it up front.

## Alternatives
- **Split a turn's cost across every task it touched.** More exact for a turn that finishes one task and starts the next, but Claude Code reports one cost per turn, and any split would be a guess.
- **Ask the agent what it worked on.** Against [ADR 012](012-checked-handoffs.md): numbers come from facts, not an agent's say-so.

## Consequences
Every task shows what it cost and how long it took, and "per merged PR" is a number you can quote. Limits:
- A turn spanning two tasks counts wholly toward the first.
- Tasks created before costs were recorded show $0.00, and tasks started before this change show no time.
- Time counts from first In progress, so waiting in the backlog isn't included.
- Below 1024px the top bar has no room for the spend, so the costs open only with <kbd>$</kbd>.
