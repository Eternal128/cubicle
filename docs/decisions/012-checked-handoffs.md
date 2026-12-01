# 012: Tasks move on checked handoffs, not on an agent's word

**Status:** Accepted

## Context
A task moved forward when an agent said so. The lead's task was free text, so "done" meant whatever the worker decided, and nothing stopped a worker from deleting a failing test to make CI pass. Adding QA, review and security agents (the bigger office) only helps if each step has something concrete to check against.

## Decision
Every step is a handoff with a fixed shape, checked by zod at the tool boundary. Cubicle then checks every fact it can measure itself.

| Handoff | From | Cubicle checks |
| --- | --- | --- |
| Spec (`create_task`) | Lead | 1–10 acceptance criteria; high risk has reasons; listed files exist; quoted rules are really in AGENTS.md / CLAUDE.md; the **risk floor**: risky words or paths force high risk, with the reason |
| Build (`open_pull_request`) | Builder | Every criterion answered once, with evidence; how it was tested (commands, or a reason); the risk floor again on the files the branch touches; no tests on the base branch deleted or moved out of a test path |

- One path for every task, low risk or high: `backlog` (waiting on another task) → `spec_ready` → `assigned` → `in_progress` → `checks` → `review` (ready for you) → `done`. Low-risk tasks aren't slower: their spec is written in the same call that creates them.
- The checks after building come from a pure function of risk and the team: QA and review for every task, security too for high risk. A role nobody's hired is shown as skipped, never quietly passed. Today none are hired; QA, review and security arrive as roles (PRs 2–4 of the plan).
- The risk floor raises, it doesn't reject: a mislabelled task becomes high risk and gets more checks, and the card says why.
- The spec's checklist, with the builder's evidence, goes into the pull request body, so the human sees it on GitHub too.

## Consequences
"Done" means what the spec says, and the PR shows the evidence line by line. Specs cost the lead a little more writing per task. The risk floor is keyword- and path-based, so it can over-flag (raising a harmless task costs an extra check, nothing worse) and could miss risk phrased in unusual words. A later reviewer still reads the diff.

Checked live with real Claude Code: the lead's first spec was refused (no goal), and it fixed it; the builder answered all five criteria with evidence; the PR carried the checklist.
