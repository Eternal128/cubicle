# Changelog

## Unreleased

### Review-comment loop
- Review feedback on an open PR (a person's review or comment, or a line comment from a person or a bot like CodeRabbit) goes back to the worker who wrote it, with their branch checked out and up to date.
- The worker fixes it, runs the tests, replies on the PR with the new `reply_to_review` tool, and pushes to the same PR. The task goes back to review.
- Bot summaries, bare approvals and the agents' own replies (marked with a hidden tag) are ignored, and each comment is handled once. Feedback for a busy worker waits until they're free.
- In the office, the worker walks back to the review table, with a new "hmm" sound. In the demo, a pretend reviewer comments on the first PR, which merges only after the fix.

## 1.0.0

The first release: a team of real Claude Code agents, working on your repo, in a pixel-art office.

### The team
- A lead plans requests into small tasks and hands them out; workers build each task in their own git worktree on a `feat/` branch and open a pull request.
- Agents act only through Cubicle's MCP tools, each role with its own set, every input validated.
- Agents ask you questions when they need a decision, and wait for the answer.
- Event-driven turns: idle agents cost nothing. Each agent resumes its own Claude Code session, so it remembers earlier turns.
- Unfinished work resumes after a stop or a restart. A stuck agent can be nudged.

### Safety
- Workers only write in their own worktree; the lead can read but not edit.
- Per-role tool allow-lists; push, merge and `rm -rf` are always denied.
- `open_pull_request` refuses non-`feat/` branches and AI co-author lines. There is no merge tool.
- Spending caps per turn and per agent.
- Localhost only, with Host and Origin checks; each agent's tool endpoint needs a per-run secret.

### GitHub
- Branches are pushed and PRs opened with `gh`. Without a signed-in `gh`, the branch is pushed and the PR page is linked. Without a GitHub remote, work waits on local branches.
- Merged PRs move tasks to Done and clean up worktrees (checked every minute, or on demand).

### The office
- A pixel-art office where agents walk to the whiteboard, each other's desks, the review table and the lounge; name tags show what each one is doing.
- Task board, team chat, a "Needs you" panel, an activity drawer per agent, live spend. Light by default, with a night office in dark mode.

### Tooling
- `cubicle doctor` checks your setup and explains how to fix it.
- `cubicle --demo`: a scripted team on a made-up repo, with no API key and no cost.
- Falls back to the next free port; logs its own errors to `.cubicle/cubicle.log`.
- 124 unit, integration and system tests, browser tests, CI on Node 22 and 24, and tagged releases with a ready-to-install package.
