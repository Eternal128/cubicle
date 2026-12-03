# 023: Tickets: one branch you name, built in parts by the whole team

**Status:** Proposed. Amends [ADR 007](007-never-merge.md) (which branches Cubicle pushes) and works within [ADR 001](001-git-worktrees.md) (one worktree per worker).

## Context
At work, a change usually starts as one ticket, and the branch name is set by the ticket tracker or the team's rules: `feature/PROJ-123-add-retry`. Cubicle split every request into tasks, one `feat/<slug>` branch and one pull request each. So one ticket became several PRs with names your team doesn't use.

Asking the lead for one task fixes the PR count, but then only one worker builds while the rest of the team waits. We wanted both: your branch name and one PR, with every worker on it at the same time.

Git doesn't let two worktrees check out the same branch, and two agents editing one folder overwrite each other's files and clash in each other's test runs. So "everyone on one branch" can't literally mean one checkout.

## Decision
1. **You name the branch.** `cubicle --branch <name> "<ticket>"`, a `branch` on `POST /api/messages`, or `branch` on the Claude Code bridge's `team_request` makes the request one **ticket**. Cubicle checks the name: git's rules for branch names, never the base branch, `main`, `master` or `trunk`, and nothing under `cubicle/`. It makes the branch from the base branch, or takes it from GitHub if it's already there. It refuses a branch checked out in your own copy, because Cubicle never works in your copy. One ticket at a time.
2. **The lead splits it into parts.** Every task created while the ticket is open is a **part** of it. The lead's brief asks for parts that touch different files where possible, all created in one turn. Plan approval works as before.
3. **Parts are built in parallel, in their own worktrees.** A part's branch is `cubicle/<ticket id>/<slug>`, cut from the ticket's branch, so it has every part folded in so far. Cubicle never pushes a `cubicle/` branch.
4. **Cubicle folds each finished part in.** A part's `open_pull_request` gets the same checks as a pull request: commits exist, no AI attribution, no secrets in its history, every criterion answered, no tests removed, the risk floor. Then Cubicle merges it into the ticket's branch with `git merge --no-ff`, in a checkout of its own (`.cubicle/fold`) that's removed afterwards. Folds run one at a time.
   - **On a conflict,** the ticket's branch is left as it was. Cubicle merges the ticket's branch into the builder's part instead, leaving the conflict markers in their worktree, and hands it back to resolve, commit and hand in again.
   - A folded part is done. Tasks waiting on it are unblocked.
5. **The ticket ships as one pull request.** When every part is in and the lead isn't mid-turn, Cubicle assembles the ticket. Its spec is every part's acceptance criteria, named after their part, and high risk if any part is. Its build report is the parts' answers, renumbered to match. Cubicle checks the whole branch again (attribution, secrets, removed tests, risk floor), pushes it and opens one PR. If that fails, it says why and tries again every minute.
6. **Checks and review run on the whole ticket.** QA, the auditors and the reviewer read the ticket branch as one task. Changes they ask for, review comments and CI failures go to whoever folded the last part in, who works directly on the ticket branch (nobody else is on it by then). New parts are refused once the ticket is assembled.
7. **Merged or closed, the ticket is over.** Closing a ticket's PR ends the ticket (unlike a normal task, which goes back to assigned), so the team is free for the next one.

The state machine gains one move: `in_progress → done`, used only when a part is folded in.

## Why not the alternatives
- **One builder, the checkers after:** small and safe, but only one agent writes code at a time. It doesn't do what was asked.
- **Everyone in one checkout:** agents overwrite each other's files and test runs, and it reverses ADR 001.
- **Push each part and open stacked PRs:** that's several PRs again, and the parts' branches would be public.
- **Let the lead or a worker merge:** agents act only through Cubicle's tools ([ADR 002](002-agents-act-through-mcp.md)), and `git merge` stays denied for every agent. Folding is a step Cubicle takes after checking the handoff.

## What stays true from ADR 007
Cubicle still never merges into the base branch and never pushes to it. The only branches it pushes are a builder's `feat/<slug>` branch, or the ticket branch you named, and only after the same checks. Merging the ticket's PR is still yours.

## Consequences
Your team's branch name, one PR, and every worker busy at once. Costs and limits:
- **Conflicts cost a turn.** Parts that touch the same files conflict when folded, and the builder spends a turn resolving them. The lead is asked to split by file to keep this rare.
- **Checks see the ticket, not each part.** A failing check goes to one builder, who may need to fix code another builder wrote.
- **The lead must plan every part in one turn.** If it adds a part after the others are folded in, the ticket may already be assembled, and the new part is refused.
- **Part branches stay** under `cubicle/` in your local repo after they're folded in. They're never pushed.
- **One ticket at a time.** A second ticket waits until the first is merged or closed.
- The demo can't start a ticket from the browser yet: use `--branch` with `--demo`.

Checked in the demo with the scripted team: three parts, built by two workers at the same time, were folded into `feature/PROJ-12-polish-the-store`. Cubicle opened one PR, every check passed on the whole branch, and review feedback went back to the last builder, who updated the same PR. Folding, conflicts and the hand-back are tested against a real temp repo.
