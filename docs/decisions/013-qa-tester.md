# 013: A QA tester whose work Cubicle checks

**Status:** Proposed (bet)

## Context
With checked specs and handoffs ([ADR 012](012-checked-handoffs.md)), every task says what "done" means and the builder gives evidence for each criterion. But the builder grades their own homework: they write the tests that prove their code works, and the human is the first independent check. A QA role was the first checkpoint in the bigger-office design.

## Decision
A hireable `qa` role. When a task reaches checks and QA is free:

1. Cubicle takes the builder's worktree away (one copy of a branch at a time), gives QA its own on the same branch, and records the branch's commit (`qaStart`).
2. QA reads the spec and the builder's evidence, writes tests against the spec and its edge cases, commits, and calls `report_tests`.
3. Cubicle checks, itself:
   - QA's commits (`qaStart..HEAD`) touch only test files (same test-path rules as the base-branch guard);
   - no AI attribution, no base-branch tests removed;
   - it **runs the test command** (Settings → Running, else the detected one) in QA's worktree and goes by the exit code: QA can't pass a task whose tests fail. With no test command, the result is marked unverified. Since [ADR 026](026-sandboxed-qa-test-run.md), that run is in the OS sandbox while the sandbox is on.
4. It pushes QA's tests to the same PR, records each test file's git object id as QA-owned, and either moves on (next check, or to you) or sends the task back to the builder with the failures and the output's tail.
5. A builder's later push is refused if any QA-owned file's object id changed or the file is gone, quoting the diff.

QA uses the builders' tools; the test-only rule is enforced at the handoff, deterministically, rather than with Claude Code path rules that vary by repo layout.

## Consequences
Every task gets an independent, adversarial test pass, and "it passed QA" means Cubicle saw the tests pass. Costs: one more agent turn per build (and per fix), QA's worktree setup, and a test run per handoff. Builders lose their worktree when QA takes the branch (it's recreated if the task comes back), so anything uncommitted after opening the PR is dropped.
