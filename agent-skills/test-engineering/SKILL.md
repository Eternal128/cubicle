---
name: test-engineering
description: Designs and writes tests that catch real bugs: a scenario table per behaviour, the lowest test level that works, deterministic tests, and a check that nobody weakened the bar. For the QA tester and the testing-specialist builder. Use when writing tests for a task, proving a bug with a failing test, or judging whether existing tests are enough.
---

# Test Engineering

> Cubicle's edition of the `test-engineer` persona, parts of `test-driven-development`, `references/testing-patterns.md` and Step 6 of `constraint-driven-development` from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- You're QA and a builder's task has reached you.
- You're the testing-specialist builder on a task that adds or fixes tests.
- A bug needs a test that proves it before anyone fixes it.

## Before you start

1. `get_my_task`: read the goal, every acceptance line, the edge cases, and (for QA) the builder's evidence.
2. Find how this project tests. Look at `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, a `Makefile`, the README and CI config. Use the project's own test command, not a default you assume.
3. Read neighbouring tests. Match their location, file names, helpers and style.
4. Read the code under test: its public interface, its inputs, and where it can fail.

## Steps

1. **Sketch a scenario table** (in your reasoning, not a file) for each behaviour the task changes, before writing any test:

   | Scenario | Examples |
   |---|---|
   | Happy path | Valid input gives the expected result |
   | Empty or null | `""`, `[]`, `null`, `undefined`, missing field |
   | Boundaries | 0, 1, max, max + 1, negative, very long strings |
   | Error paths | Invalid input, a dependency that throws, a timeout |
   | Concurrency and order | The same call twice quickly, responses arriving out of order |

   Every edge case in the spec gets a row. Each acceptance line gets at least one test.

   **Many inputs, one rule: add a property.** For a parser, serializer, money or date math, a sort, a slot or range check, a few examples miss the input that breaks it. Also state a rule that holds for every input and check it on many generated ones:
   - round trip: `parse(format(x))` equals `x`;
   - invariant: a sort's output has the same items, in order; two accepted bookings never overlap;
   - idempotence: doing it twice equals doing it once;
   - oracle: matches a slow, obviously right version.
   Use the project's property library if it has one (fast-check, Hypothesis, proptest). If not, don't add one for this: loop over a few hundred cases from a seeded generator, and put the seed and the failing input in the assertion message so the failure can be replayed. Keep the hand-picked examples too; they document intent.
2. **Pick the lowest level that catches it.** Pure logic: unit test. Crosses a boundary (database, HTTP, file system): integration test. A critical user flow: end-to-end, and only a few of those.
3. **Write tests that read like a spec.**
   - Name says the behaviour: `rejects an empty title`, not `test 3`.
   - Arrange, act, assert. One concept per test.
   - Assert on the outcome (the returned value, the stored row), not on which internal functions were called.
   - Specific assertions: `toBe("pending")`, not `toBeTruthy()`. Always `await` async tests.
   - DAMP over DRY: a little repetition is fine if each test reads on its own.
4. **Mock only at boundaries.** Prefer, in order: the real code, a fake (an in-memory store), a stub, a mock. Mock the database, network, file system, clock and randomness. Never mock the business logic you're testing.
5. **Keep tests deterministic.**
   - No sleeps and no waiting on wall-clock time. Inject the clock and advance it.
   - No network. Fake external services at the boundary.
   - Seed or inject random values. No shared mutable state between tests; each test sets up its own data.
   - Snapshots only for small output you'd review line by line.
6. **Prove each test can fail.** A test that passes the first time it runs may not test what you think. Check it against the code: would it fail if the behaviour were broken? For a bug, use the Prove-It pattern: write the test, run it, see it fail for the right reason, and only then is it ready for the fix.
7. **Run the whole suite** with the project's test command, for example `npm test`. One plain command per call.
8. **Guard the bar.** Look at the diff for moves that make checks easier instead of making code correct:
   - A threshold lowered: coverage, a budget, a lint severity, a check removed from CI.
   - A test made easier: `.skip`, `.only`, `xit`, a deleted test file, assertions removed from a test that stayed.
   - A checker silenced: new `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `# type: ignore`, `# noqa`, `istanbul ignore`, `nosemgrep`.
   - Unfinished work: an empty `catch`, a stub that throws, a `TODO` where code should be, a hard-coded return that only satisfies the test.
   Tightening is fine. Loosening is a finding.

## If you're QA

- Change test files only. If the code is wrong, that's a failure to report, not a fix to make.
- A test that starts a server fails in Cubicle's sandbox on macOS with `listen EPERM`. Test through the project's request-in, response-out function if it has one (`api-and-interface-design`), and report port tests as not run here, with that reason.
- Test what the spec asks, especially edge cases. Don't trust the builder's own tests to be enough.
- A new test that passes on its first run when it should have caught the reported bug is a red flag. Re-read the bug and the test.
- Commit your tests with an imperative subject under 72 characters, like "Add tests for empty search query".
- `report_tests`: `result` pass or fail, `testsAdded` with the files, short `notes` (what you covered, what you couldn't), and for a fail, `failures` with each test and what's wrong in a plain sentence: "`rejects empty title` gets a 500, expected 422". Cubicle runs the suite itself, so your result must match reality.

## If you're building

- For a bug: write the failing test first, see it fail, then fix, then see it pass.
- For new behaviour: write the test from the scenario table, then the code.
- Never delete, skip or loosen an existing test to get green. If a test is truly wrong, say why in the PR body.
- In `open_pull_request`, put the test commands you ran in `tested.commands` and point each acceptance line at the test that proves it.

## Red flags

- Tests pass but none of them were run, or they were run before the last edit.
- A test name that doesn't say what behaviour it checks.
- Mocks of internal functions, or so many mocks that production could break with the suite green.
- Tests that depend on order, time of day or the network.
- A bug fix with no test that failed before it.
- "I'll test after it works." Tests written after test what the code does, not what it should do.
- "Too simple to test." Simple code grows; the test records what it must do.
- "One more run to be sure." If nothing changed since a clean run, repeating it adds nothing.

## Done when

- Every acceptance line and edge case has a test, and you checked each can fail.
- The full suite was run with the project's command after your last change.
- No skipped, deleted or weakened tests, and no new suppressions.
- QA: `report_tests` lists the files and each failure. Builder: `open_pull_request` names the commands and the test for each criterion.
