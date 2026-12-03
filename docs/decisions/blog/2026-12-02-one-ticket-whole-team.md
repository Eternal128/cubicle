# One ticket, one branch, the whole team on it

*2026-12-02 · James William Hanzell · ADR [023](../023-tickets.md)*

I wanted to use Cubicle at my job, and hit a wall in the first five minutes. At work, a change is a ticket. The ticket comes with a branch name, made by the tracker or set by the team's rules: `feature/PROJ-123-add-retry`. One ticket, one branch, one pull request. Cubicle did the opposite: it split every request into tasks, gave each its own `feat/<slug>` branch, and opened a PR per task.

This post is about making Cubicle fit that, without giving up what makes it worth using: several agents working at the same time.

## Three ways to put a team on one branch

The easy fix is to tell the lead "one task". Then you get one branch and one PR, but one builder writes all the code while the other builders sit on the sofa. That's just Claude Code with extra steps.

What I actually wanted was every builder on the ticket at once. There were three ways to get it.

| Option | What happens | Problem |
| --- | --- | --- |
| Everyone in one checkout | All builders edit the same folder on the ticket branch | They overwrite each other's files mid-edit, and one agent's `npm test` runs against another's half-written change. Git also refuses to check out one branch in two worktrees. |
| One builder, the checkers after | One builder writes it; QA, the auditors and the reviewer follow | Safe, but only one agent writes code. |
| **Parts, folded in** | Each builder builds a part on a private branch cut from the ticket branch; Cubicle merges finished parts into the ticket branch | Parts can conflict, and something has to merge. |

The third one is how human teams already work: short-lived branches off a shared integration branch. And Cubicle already had most of what it needs. [ADR 001](../001-git-worktrees.md) gives every builder a worktree. [ADR 012](../012-checked-handoffs.md) gives every handoff a shape Cubicle can check. The new part is the merge.

## Who merges?

This was the hard decision. Cubicle's safety story leans on [ADR 007](../007-never-merge.md): there is no merge tool, and `git merge` is denied for every agent. I didn't want to weaken that.

So no agent merges. **Cubicle** does, as a step after the handoff checks pass, and only into the ticket branch, never the base branch. A part's `open_pull_request` runs the same checks a real pull request gets: commits exist, no AI attribution, no secrets anywhere in the history, every acceptance criterion answered with evidence, no tests removed, and the risk floor on the files it touched. Only then does `foldBranch` run:

```ts
// src/server/workspace/git.ts
await exec("git", [...NO_HOOKS, "worktree", "add", path, into], this.root);
try {
  await exec("git", [...NO_HOOKS, "merge", "--no-ff", "-m", message, part], path);
  return { conflicts: [] };
} catch (error) {
  const conflicts = await this.unmerged(path);
  await exec("git", ["merge", "--abort"], path).catch(() => undefined);
  if (conflicts.length === 0) throw error;
  return { conflicts };
} finally {
  await exec("git", ["worktree", "remove", "--force", path], this.root).catch(() => undefined);
}
```

A few details in there are deliberate:

- **Its own checkout.** The merge happens in `.cubicle/fold`, a worktree that exists only for the length of the merge. Not in a builder's desk, and never in your copy.
- **`--no-ff`.** Every part shows up as one merge commit, `Fold "Retry in the client" into feature/PROJ-123`, so the ticket branch's history says what was built in which part.
- **`NO_HOOKS`.** The part's branch is agent-written code, hook scripts included. Cubicle's own git runs with your full environment, so it never runs the repo's hooks.
- **One at a time.** Two builders can finish within a second of each other. Folds share that checkout and the ticket branch, so the tool host runs them through a small promise queue.

## Conflicts go back to the builder

Parts that touch the same lines will conflict. The first thing I ruled out was Cubicle resolving conflicts itself. That's a judgement call, and judgement belongs to an agent whose work then gets checked.

So on a conflict, the ticket branch stays exactly as it was (`merge --abort`), and Cubicle merges the ticket branch into the builder's part instead, in their own desk:

```ts
const merged = await this.workspace.mergeTicket(agent.name, ticket.branch);
throw new ToolError(foldConflictNotice(ticket.branch, fold.conflicts, merged.conflicts));
```

The builder's tool call fails with the list of files and the conflict markers already in their worktree. They resolve, commit, and call `open_pull_request` again. That's the same loop as the existing "merge conflicts on your PR" path, pointed at a different branch. The real-git integration test does exactly this: two parts both rewrite `README.md`, the second fold reports `["README.md"]`, the ticket branch's head doesn't move, the builder resolves, and the fold goes through.

The lead's brief also asks it to split by file where it can. That's the cheap fix: conflicts you never create cost nothing.

## When is a ticket finished?

This one looked easy and wasn't. "When every part is folded in" is wrong, because the lead creates parts one `create_task` call at a time. If the first part folds before the lead has created the third, the ticket would ship with two thirds of the work.

The rule is: every part is folded in, **and** the lead isn't mid-turn. Assembly is tried after every fold, after every lead turn, and on the minute-by-minute sync. The brief also asks the lead to create all the parts in one turn. If it adds one later anyway, Cubicle refuses it with a sentence saying who to send the change to instead.

## One spec for the whole ticket

Checkers need a spec to check against, and the ticket doesn't have one: its parts do. So `core/ticket.ts` builds one. It's a pure function, unit-tested, and the browser demo runs the same code:

- **Acceptance criteria:** every part's, prefixed with the part's title (`"Client: Retries three times"`), so the reviewer can see where each came from.
- **Risk:** high if any part is. One risky part makes the whole PR risky.
- **The build report:** the parts' answers, renumbered to match. Part 1's criteria come first, then part 2's are offset by part 1's count, and so on. A test checks that the numbers line up exactly with the spec, since `checkBuildReport` rejects anything that doesn't.

Then Cubicle checks the **whole** ticket branch again before pushing it, because the folds themselves added commits, and opens one PR. From there it's an ordinary task. QA, the auditors and the reviewer read the whole ticket. Anything they send back goes to whoever folded the last part in, who works directly on the ticket branch (by then nobody else is on it).

## The branch name is yours, within limits

Letting you name the branch meant writing down what's allowed. `ticketBranchProblem()` follows git's own naming rules (no spaces, no `..`, no part starting with `.` or ending in `.lock`), plus three of Cubicle's:

- never the base branch, `main`, `master` or `trunk`;
- nothing under `cubicle/`, which is where the parts live and which Cubicle never pushes;
- never a branch checked out in your own copy of the repo. Cubicle would have to touch your files to build on it, so it tells you to `git switch` first.

If the branch already exists on GitHub (the tracker made it), Cubicle fetches it and builds on top.

## What I checked

- **The demo, end to end:** `cubicle --demo --branch feature/PROJ-12-polish-the-store "…"`. Three parts, two builders working at the same time, three folds, PR #1 from the named branch, all five checks passing on the whole ticket. The pretend GitHub reviewer's comment went back to the last builder, who updated the same PR.
- **Real git:** making the branch, building parts from it, clean folds, the conflict hand-back, and refusing a branch checked out in your copy, all against a temp repo.
- **The suite:** all 454 tests pass, including the new ones for tickets.

## What it costs, and what would change my mind

- **Conflicts cost a turn.** Badly split parts mean more resolving.
- **One builder answers for everything** after assembly, including code another builder wrote. If that turns out to be a real problem, route each finding to the part whose files it names.
- **Part branches pile up** under `cubicle/` locally. Deleting them after the ticket merges is an easy follow-up.
- **One ticket at a time.** If people want two tickets in flight, the "open ticket" check becomes a list, and parts need to say which ticket they belong to.

The rule I care most about didn't change: agents still can't merge anything, and nothing reaches your base branch without you clicking merge.
