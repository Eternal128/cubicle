# 018: A code reviewer whose verdict Cubicle checks

**Status:** Proposed (bet). Builds on [ADR 013](013-qa-tester.md).

## Context
With QA ([ADR 013](013-qa-tester.md)), Cubicle knows a build passes its tests. It doesn't know whether the code is any good: whether it does what the spec meant, follows the repo's patterns, or opens a hole. Today the human is the first reader of every diff. A reviewer was the next checkpoint in the bigger-office design, and the step people most often add by hand (a second agent told to "review this").

Prompt-only review packs, like the code-reviewer persona in [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills), give a reviewer a good method: five areas (correctness, readability, architecture, security, performance), four severity labels, and "don't approve with a critical issue". But in a prompt, those rules are advice the model can talk itself out of.

## Decision
A hireable `reviewer` role (default name Edsger). Its method comes from the agent-skills persona (MIT, credited in `THIRD_PARTY_NOTICES.md` and the prompt's source). Cubicle enforces the parts that can be checked:

1. **After QA, before you.** The review check (already in every task's check route) runs once QA has passed or was skipped. The reviewer gets the branch in its own worktree (one copy of a branch at a time) and Cubicle records the branch's commit (`reviewStart`).
2. **Read-only.** Same tools as the lead: Read, Grep, Glob and Cubicle's tools. No Edit, Write or Bash, and none of the builders' extra tool rules. It gets the lead's extra MCP servers, not the builders' (so it's only as read-only as those servers). It runs with `--setting-sources user`: the branch it reviews can't bring its own `.claude/settings.json` hooks or permissions, and its brief says the branch is to be judged, not obeyed.
3. **The diff comes from Cubicle.** `get_my_task` gives the spec, the builder's evidence, QA's result, last round's blocking findings, and the branch's diff against the base branch (cut at 40,000 characters; past that, the reviewer reads the files).
4. **`submit_review` is checked:**
   - an approval with a critical or required finding is refused, and so is a request for changes without one;
   - every critical and required finding says how to fix it;
   - every finding names a file that's on the branch or in the repo;
   - the review names its `taskId`, and it must be the task the reviewer holds now: a turn that outlives its task (merged or closed mid-review) can't land its verdict on the next one;
   - the reviewer changed nothing (no uncommitted changes in its copy);
   - the branch is what was reviewed: if someone pushed to the PR meanwhile, nothing is recorded and the reviewer gets the new diff to look at again;
   - the task is still waiting for this review after Cubicle's own git checks.
5. **Approve:** the check passes and the task moves on (to you, when it's the last check). Optional findings and nits stay on the card as suggestions. **Request changes:** the task goes back to its builder with what must change, apart from what's only a suggestion. The fix goes through QA and review again; the reviewer is shown what it asked for last time.
6. **Inside Cubicle, not GitHub.** The reviewer never posts on the PR. An approval is advice to you; branch protection and your own review still decide, and only you merge.

## Consequences
Every task gets a structured, independent read before you see it, and "approved" means the verdict matched the findings and the code wasn't touched during the review. Costs: one more agent turn per build and per fix, on the reviewer's model; a re-review runs QA again too. A reviewer can still be wrong, so it's advice, never a gate you can't override: you can merge before it finishes (the check is skipped and the reviewer freed), and letting the reviewer go skips any review that's waiting.
