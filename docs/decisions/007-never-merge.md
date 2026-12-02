# 007: Cubicle never merges and never pushes to main

**Status:** Accepted. Amended by [ADR 021](021-tickets.md): Cubicle also pushes a ticket branch the human named, and folds a ticket's parts into it locally. It still never merges into the base branch.

## Context
Autonomous agents writing code is useful only if a human stays in control of what ships.

## Decision
There is no merge tool. Workers can't run `git push` or `gh pr merge` (denied in every role). `open_pull_request` is the only way code leaves a desk, and it refuses non-`feat/` branches and commits with AI co-author lines. Cubicle watches PRs and moves tasks to Done only after the human merges.

## Consequences
The human is always the review gate. The cost is one click per PR, which is the point.
