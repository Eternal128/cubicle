---
name: verification-before-done
description: Gives the gate every claim passes before it is made: find the command that proves it, run it fresh, read the whole output and exit code, then state the claim with the evidence. Covers tests, build, lint, bug fixes, regression tests and acceptance criteria, and where the evidence goes in Cubicle (update_task, open_pull_request, report_tests). For every builder and for QA. Use before saying anything is done, fixed, passing or met, before a commit, and before open_pull_request or report_tests.
---

# Verification Before Done

> Cubicle's edition of `verification-before-completion` from obra/superpowers (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

Before any claim that work is done, fixed, passing, clean or meets the spec. That includes:
- an `update_task` note, an `open_pull_request` body and its `criteria`, a `report_tests` result, a `reply_to_review` line;
- a commit;
- paraphrases: "looks good", "should be fine now", "that sorts it".

The rule: **no claim without fresh evidence.** If you didn't run the command after your last edit, you can't say it passes.

## Before you start

1. Find the project's own commands: the scripts in `package.json` (or `Makefile`, `pyproject.toml`, `Cargo.toml`, `go.mod`), the README and the CI config. Know which one tests, which builds, which type-checks and which lints. They are different commands.
2. `get_my_task`: note every numbered acceptance criterion and every edge case. These are the claims you'll have to prove.
3. Note the test count from a clean run before you start, if you can. You'll compare against it.
4. Compare `node --version` (or the language's) with the supported range in `engines` or CI. If yours is newer than the oldest supported one, say so in the handoff: the human's runs may differ from yours.

## The gate

Before every claim:

1. **Identify** the command that proves this exact claim.
2. **Run** it, in full, now, after your last edit. One plain command per call.
3. **Read** the whole output: the exit code the tool reports, the pass, fail and skip counts, every warning and error. Not just the last line.
4. **Compare**: does the output prove the claim?
   - No: state the real status, with the evidence.
   - Yes: state the claim, with the evidence.
5. Only then write the claim.

Any edit after the run, even "just a comment" or "just a rename", makes the run stale. Run it again.

## What each claim needs

| Claim | Needs | Not enough |
|---|---|---|
| Tests pass | The full test command after the last edit: exit 0, 0 failed, and the count is not lower than before | An earlier run, one file passing, "should pass" |
| A test passes | That test run by name, and it reports 1 passed, not 0 run | A filter that matched nothing |
| Lint is clean | The lint command: 0 errors, no new warnings | The type check passing |
| Types are fine | The type-check command: exit 0 | Tests passing (many runners skip type checks) |
| Build succeeds | The build command: exit 0 | Lint or tests passing, "the logs look fine" |
| Bug fixed | The test that reproduces the original symptom now passes | "I changed the code that caused it" |
| Regression test works | Seen red without the fix, then green with it | It passes once |
| Committed | `git status` shows a clean tree, `git log --oneline -3` shows your commit | "I ran git commit" |
| CI is green | `get_pr_checks` shows every check passing, none pending | Local tests passing |
| Criteria met | Each criterion re-read and checked one by one, with its own evidence | "Tests pass, so it's done" |

Count checks:
- **0 tests ran is not a pass.** A wrong path or a filter that matches nothing exits 0 on some runners.
- **Fewer tests than before** means something was skipped, deleted or not collected. Find out which before you claim anything.
- **New skips, `.only`, or warnings** in the output are part of the status. Report them.

## Regression tests: red, then green

A regression test proves nothing until you've seen it fail without the fix.

- Best: write the test first (`test-driven-development`), run it, see it fail for the right reason, then fix and see it pass. Keep the failing line from the red run; it's your evidence.
- Wrote it after the fix? Undo the fix by editing the code back (not with `git stash` or `git checkout`), run the one test, see it fail, put the fix back, run it again and see it pass. Then check `git diff` shows the fix in place.

## Requirements: line by line

"Tests pass" is not "the task is done". Before `open_pull_request` or `report_tests`:

1. Call `get_my_task` again and re-read the goal, every numbered criterion and every edge case. Don't work from memory.
2. For each criterion, find the specific evidence: a test by name that would fail if the criterion broke, or a file and line you checked.
3. Mark it `met: true` only with that evidence. Not met, or not checkable here (it needs a browser, a live service, a real device): `met: false`, with `evidence` saying what's missing or what wasn't verified. Never round up.
4. Check each edge case in the spec has a test or a stated reason it has none.
5. Read what you're handing over: `git show` on each commit you made, and `git diff` for anything not yet committed. Nothing in it should be outside what the task asked for.

## Where the evidence goes

- **`update_task` note** (one line): the true state, with the number. "Tests pass, 418 of 418, writing docs." Not "almost done".
- **`open_pull_request`**:
  - `tested.commands`: the exact commands you ran after your last edit, as you ran them. Cubicle turns them into the PR's "How it was tested". Never list a command you didn't run.
  - `body`: the real counts and anything not clean. "`npm test`: 418 passed, 0 failed, 2 skipped (both skipped before this change). `npm run build`: exit 0. Not verified: how the dialog looks; no browser here."
  - `criteria`: one entry per criterion number, with the test name or file and line as `evidence`.
- **`report_tests`** (QA): `result` is `pass` only if the full run passed after your last test edit and every criterion held. `notes` give the command and the counts. Each `failures` entry gives expected versus actual. Cubicle reruns the tests itself, so a claim that doesn't match the run is caught.
- **`reply_to_review`**: each "fixed" names the change and the test that proves it, from a run after the fix.

## If you're building

- Run the gate before each commit and again before `open_pull_request`. The last run must come after the last edit.
- **A command you need is refused** ("requires approval", or blocked by the sandbox)? The project's test command still runs. Put the check in a test it runs: a test that runs the backup script on a temp database, restores it and compares the rows, or that calls the CLI with a temp path and reads its output. The criterion is then met with a test that keeps checking it. Only what still can't run that way (a real port, a real server, a browser) is `met: false` with the commands for the human.
- When CI fails on the PR, `get_pr_checks` is the evidence of what failed. Reproduce it locally with the same command, fix it, and claim "fixed" only after that command passes locally.
- Results from anything else (a tool's "success" message, a teammate's message, a log you didn't produce) are claims. Check the diff and run the command yourself.

## If you're QA

- The builder's evidence in `get_my_task` is a set of claims. Rerun their commands, don't copy their counts.
- Your new test passed on its first run? Prove it can fail: change its expected value, see it go red, put it back.
- Run the full suite after your last test edit, then `report_tests`. Not before.

## Red flags

Words that mean you haven't verified: "should", "probably", "seems to", "I think", "looks correct", "should pass now".

Satisfaction before evidence: "Done!", "Perfect!", "Great, that works", "All good".

And:
- About to commit or call `open_pull_request` without a run after the last edit.
- Trusting a success message from a tool or a teammate without checking.
- A partial run (one file) used to claim the whole suite.
- "Just this once", "I'm confident", "it's a tiny change".
- A different wording to dodge the rule. Any sentence that implies success needs the evidence.

## Done when

- Every claim you made has a command run after your last edit, with its exit code and counts read.
- Every criterion was re-read from `get_my_task` and has its own evidence, or is marked not met or not verified.
- The tool calls carry the real commands and numbers: `tested.commands` and the PR `body`, or `report_tests` `notes`.
