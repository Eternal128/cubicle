---
name: test-driven-development
description: Drives changes with tests: a failing test first, then the smallest code that makes it pass, then a clean-up with tests still green. For every builder and for QA. Use when adding logic, fixing a bug, changing behaviour, or writing tests for a task's acceptance lines. QA writes the failing tests and never edits the code under test.
---

# Test-Driven Development

> Cubicle's edition of `test-driven-development` and `references/testing-patterns.md` from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- New logic or behaviour, a bug fix, a change to existing behaviour, a new edge case.
- QA work: turning a task's acceptance lines and edge cases into tests.

Skip it for pure config, docs or static content with no behaviour.

## Before you start: find how this project tests

The cycle is the same everywhere; the commands are not. Look at the manifest and build files (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `pom.xml`, a Makefile), the README, CONTRIBUTING and CI config. Find:
- the test framework and its config,
- how to run one focused test and how to run the whole suite,
- where tests live, how they're named, and what the neighbouring tests look like.

Use the project's own commands for every step (for example `npx vitest run test/tasks.test.ts` for one file, `npm test` for all). Examples below are TypeScript; the ideas carry to any stack.

## Steps

1. **Red.** Write a test for the behaviour you want. Run it. It must fail, and fail for the right reason (an assertion, not a typo or import error). A test that passes at once proves nothing.
2. **Green.** Write the least code that makes it pass. No extras.
3. **Refactor.** With tests green, improve names and remove duplication. Run the tests after each step.
4. Before you finish, run the full suite once.

**Bug fixes (prove it first).** Don't start with the fix. Write a test that reproduces the bug and watch it fail. Then fix, watch it pass, and run the full suite.

```ts
it('sets completedAt when a task is completed', async () => {
  const task = await service.createTask({ title: 'Test' });
  const done = await service.completeTask(task.id);
  expect(done.completedAt).toBeInstanceOf(Date); // fails before the fix
});
```

## Writing good tests

| Level | Share | Covers |
|---|---|---|
| Unit (small) | ~80% | Pure logic. One process, no I/O, milliseconds. |
| Integration (medium) | ~15% | Crossing a boundary: API, database, file system. Localhost only. |
| End-to-end (large) | ~5% | Critical user flows only. |

- **Test state, not calls.** Assert on the result ("tasks come back newest first"), not on which internal method ran. Call-checking tests break on every refactor.
- **DAMP over DRY.** Each test tells its whole story. Some repetition is fine if it keeps a test readable without chasing helpers.
- **Real over fake over stub over mock.** Mock only at boundaries that are slow, non-deterministic or have side effects you can't control: network, external APIs, email, the clock. Don't mock your own business logic, validation or pure functions.
- **Arrange, act, assert.** Set up, do one thing, check the outcome.
- **One concept per test**, named like a spec: `[unit] [behaviour] [condition]`, such as `createTask throws ValidationError when title is empty`. Not "works" or "test 3".
- **Deterministic.** No network, no sleeps or wall-clock waits. Inject or fake the clock and pass dates in. Code that depends on a time zone gets a test that would fail in another one: pick a date where the zones disagree (just after midnight in one, still yesterday in the other), so the test doesn't pass only on a machine set to the right zone. Each test sets up and cleans up its own state. Always `await` async work and assert on rejections with `rejects`.
- **Real boundaries for crash and rollback.** A thrown error is not a process crash; a mocked transaction is not a rollback.
- **A test you can run beats one you can't.** Cubicle's sandbox stops a test from opening a port (`listen EPERM`). Drive HTTP code through a function that takes a request and returns a response (`api-and-interface-design`), and keep that test in the PR: a test written only to check your work is the one that ran. Port tests that couldn't run are "not run", never a pass.
- **Background work ends inside its test.** Work a call starts and doesn't await (a send, a timer) must be awaitable, for example a `drain()` the test and shutdown both call. Otherwise it finishes during the next test and breaks it.
- Find UI elements by role or label, not by test id, when the project's tools allow it.

| Anti-pattern | Fix |
|---|---|
| Testing internals | Test inputs and outputs |
| Flaky timing or order | Fake the clock, isolate state |
| Testing the framework or a library | Test your own code only |
| Huge snapshots nobody reads | Assert specific values |
| Shared mutable state | Setup and teardown per test |
| `skip` to get green | Fix the test or delete it with a reason |
| Broad assertions (`toBeTruthy`) | Assert the exact value or error |

## If you're building

Follow the steps above for each slice. Write the test with or before the code, never "after it works". Put the commands you ran in `tested.commands` and point each acceptance line's evidence at the test that proves it.

## If you're QA

- You may change test files only. **Never edit the code under test**, not even a one-line fix.
- Write tests from the spec (acceptance lines and edge cases), not from reading the implementation. Cover error paths and boundaries, not only the happy path.
- When a test fails because the code is wrong, leave it failing. Report it; don't weaken the assertion to make it pass.
- If a new test passes on its first run, make sure it can fail: change its expected value, see it go red, then put it back.
- Never skip, delete or loosen an existing test to get a green run.

## Red flags

- Code with no test, or a bug fix with no reproduction test.
- Using `npm test` without checking what the project actually runs.
- "All tests pass" when no tests ran (check the count).
- "I'll write tests after." Tests written after test the code you wrote, not the behaviour you wanted.
- "Too simple to test." Simple code grows; the test records what it should do.
- "I tested it by hand." That doesn't last past the next change.
- A test that checks mocks were called instead of what happened.
- Re-running the same command with no code change in between.

## Done when

- Every new behaviour has a test, and every bug fix has a test that failed before the fix.
- The full suite passes with the project's own command, nothing is skipped, and coverage hasn't dropped (if it's tracked).

**Builder:** `open_pull_request` with `tested.commands` and per-criterion evidence naming the tests.

**QA:** `report_tests` with `result` (pass or fail), `testsAdded` (file and test names), `notes` (what you covered and what you couldn't), and `failures`: one `{test, reason}` per failing test, with expected versus actual and where you think the bug is (`file:line`). Cubicle then runs the test command itself, so report exactly what you saw.
