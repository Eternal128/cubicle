# 009: Review feedback goes back to the agent who wrote the code

**Status:** Accepted

## Context
A pull request is rarely right the first time. Without a loop, every review comment meant the human doing the fix, or re-explaining it to the lead as a new task, which loses the context the author had.

## Decision
Cubicle reads each open PR's reviews, line comments and general comments when it checks PRs (every minute, or on demand). New, actionable feedback goes to the worker who opened the PR: the task moves from review back to in progress, their worktree is recreated on the same branch and fast-forwarded to the remote, and they get the comments in their inbox. They fix, commit, reply with `reply_to_review`, and call `open_pull_request` again, which pushes to the same PR.

- **What counts:** line comments from anyone; a person's review that requests changes or says something; a person's general comment. Bot summaries and bare approvals don't.
- **No echo:** every agent reply carries a hidden `<!-- cubicle:agent-reply -->` marker, and Cubicle never sends those back. Each comment's id is remembered on the task, so it's handled once.
- **Busy authors:** if the author is working on something else, the feedback waits on the task until they're free. It doesn't go to another worker, who wouldn't know the code.
- **Disagreement is allowed:** the agent may decline a comment, but must say why in its reply.

## Comments left in Cubicle
You can also comment on a line of a task's diff on its card. Each comment waits on the task (`pendingComments`, so it survives a restart) and goes through the same loop as a GitHub line comment. A builder who already holds the task hears at once; during checks it waits until the task is ready for you. These comments aren't posted to GitHub.

## Consequences
Reviews from people and bots (CodeRabbit, Copilot) close the loop on their own, and the human still merges ([ADR 007](007-never-merge.md)). The cost is three extra GitHub API calls per open PR per check, and agents may spend budget on comments that didn't need code changes.
