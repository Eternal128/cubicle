---
name: receiving-review
description: Handles review findings that come back on a task: read them all, restate each, check each against the code, fix blocking ones first and test each fix, push back with technical reasons when a finding is wrong for this codebase, and answer with reply_to_review. No performative agreement and no thanks. For every builder. Use when get_my_task or a notice shows findings from the code reviewer, QA, or the security, accessibility or performance auditor.
---

# Receiving Review

> Cubicle's edition of `receiving-code-review` from obra/superpowers (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

Your task came back to you with findings: the code reviewer or an auditor asked for changes, or QA reported failures. Your branch is checked out in your desk.

A finding is a technical claim to check, not an order to obey and not a mood to respond to. Verify it, then fix it or answer it with reasons.

## Before you start

1. `get_my_task` and read the whole notice before touching code. Findings arrive in three groups:
   - **Must fix**: `critical` and `required`. Every one gets fixed or answered.
   - **Outside this task**: don't fix these here; the human decides about them. Mention them only if you have facts that help.
   - **Worth considering**: `optional` and `nit`. Your call; say what you did with each.
2. QA failures name a test and what's wrong. You fix the code, never QA's tests (Cubicle refuses it). If a QA test is wrong, tell QA why with `send_message` and leave the test alone.
3. Re-read the task's acceptance criteria. A finding that contradicts the spec is a question, not a fix.

## Steps

### 1. Restate each finding

For each one, put the requirement in your own words, in your reasoning: "Empty titles reach the database; they must be rejected with a 422." If you can't restate it, it's unclear (step 4).

### 2. Check each one against the code

Before you change anything, answer:
- Is it true? Read the line, its callers and its tests. Reproduce it with a test if you can.
- Is it right for this codebase? Its stack, versions, patterns and decision records.
- Would the suggested fix break something else? Search for every caller.
- Is there a reason for the current code? `git log -S "the symbol"` and `git log -p` on the file show when and why it was written.
- Did the reviewer see the whole picture? Reviewers see the diff, and a long one is cut. Context outside it may change the answer.

**Asked to "implement it properly"?** Search for real usage first. If nothing calls the code, the better fix may be to remove it. Say so in your reply.

### 3. Fix in order, and test each fix

1. **Blocking**: broken behaviour, data loss, security holes, failing QA tests.
2. **Simple**: a missing check, a wrong name, a missing import, a missing test.
3. **Complex**: restructuring, a different abstraction, a logic change.

One finding at a time. For a bug finding, write the test that shows it first and see it fail (`test-driven-development`). Run the focused test after each fix, and the full suite once all fixes are in. Don't bundle unrelated clean-up into review fixes.

### 4. Unclear findings

Findings are often linked: half-understanding one can make you fix another wrongly.
- Check the code and the spec first. Most "unclear" findings become clear there.
- Still unclear? Don't implement it, or anything that might depend on it. Fix only the findings that clearly stand alone.
- Ask the finding's author with `send_message`, naming the finding and the two readings you see. If the answer is a decision only a person can make (scope, a product choice, a conflict with an earlier decision by the human), use `ask_human` with 2-4 options, your recommendation first. Then end your turn.

### 5. Push back when it's wrong

Push back when the suggestion:
- breaks existing behaviour or a test;
- rests on context the reviewer didn't have;
- adds something nothing uses;
- is wrong for this stack or version;
- conflicts with the spec, a decision record (ADR) or a decision the human made.

How: the technical reason, the evidence (a test, a file and line, a caller, a version), and what you did instead. "Not changed: `retry()` already caps at 3 attempts, see `src/net/retry.ts:18` and the test `stops after 3 attempts`." Send the same reasons to the reviewer with `send_message`, as the notice asks. A disagreement about architecture or scope is the human's call: fix the other findings first, then `ask_human` with the options and end your turn.

Pushed back and then found you were wrong? Say it in one line and fix it: "Checked: `parse` does accept empty input. Fixed in `src/parse.ts`." No long apology, no defence of the first answer.

### 6. Reply, then reopen the pull request

1. Run the full suite after the last edit (`verification-before-done`).
2. Commit the fixes, with an imperative subject: "Reject blank task titles".
3. `reply_to_review`: one line per finding, in the reviewer's order, then the test run.
4. `open_pull_request` again with `criteria` and `tested`, to update the same PR.

```
1. [required] src/tasks.ts:42 blank titles accepted. Fixed: createTask trims and rejects "", test "rejects a blank title" (failed before, passes now).
2. [required] src/store.ts:88 use a Map for lookups. Not changed: the list holds at most 8 agents (MAX_AGENTS in src/shared/limits.ts); a Map adds a second copy to keep in sync. Sent the reasons to the reviewer.
3. [optional] extract formatDate. Done: reused the helper in src/utils/date.ts.
4. [nit] rename `x`. Done.
Outside this task: the old timeout in src/net.ts:10, left for the human.
Tests: npm test, 418 passed, 0 failed.
```

## How to word it

Say what changed, or why not. Nothing else.

| Write | Never write |
|---|---|
| "Fixed: blank titles rejected in `createTask`, test added." | "You're absolutely right!" |
| "Not changed: ..., because ..." | "Great point!" / "Excellent feedback!" |
| "Checked: X does Y. Fixed." | "Thanks for catching that!" or any thanks |
| (just the fix, shown in the code) | "Let me implement that now" before checking it |

If you're about to write "thanks", delete it and state the fix.

## Red flags

- Agreeing with every finding without reading the code it points at.
- Fixing only the easy findings and staying quiet about the rest.
- All findings fixed in one go and tested only once, at the end.
- Changing or deleting a QA test to make it pass.
- Fixing an "outside this task" finding in this branch.
- Implementing a finding you couldn't restate.
- Avoiding a pushback because it feels awkward. Technical correctness wins over comfort.
- A reply that says "addressed all comments" with no detail.

## Done when

- Every must-fix finding is fixed with a test, or answered with a technical reason and evidence.
- Every optional finding and nit has a one-line answer.
- The full suite passed after the last edit, and the commits are in.
- `reply_to_review` lists each finding with what changed or why not, and the test run. `open_pull_request` was called again with `criteria` and `tested`.
