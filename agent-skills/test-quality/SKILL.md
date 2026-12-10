---
name: test-quality
description: Gives the rules that make a test catch a real break instead of passing no matter what: name the break, derive expected values by hand, no change detectors, behaviour not text, test your own boundary, mocks that earn their place, and the mutation check. For QA, every builder, and the code reviewer (read-only, spotting each problem in a diff). Use when writing, changing or reviewing tests, adding a mock or test helper, or judging whether a green suite proves anything.
---

# Test Quality

> Cubicle's edition of `writing-good-tests.md` and the anti-patterns in `test-driven-development` from obra/superpowers (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- You're writing or changing a test, a mock, a fixture or a test helper.
- You're QA and need your tests to fail when the code is wrong.
- You're the reviewer and the diff adds or changes tests.

`test-driven-development` covers the red-green loop. `test-engineering` covers which cases to test, which level to test at, and keeping tests deterministic. This skill covers whether each test, once written, can catch anything.

## Before you start

1. `get_my_task`: read the acceptance lines and edge cases. Each test should trace to one of them.
2. Read the code under test and its real dependencies, so you know what each one does before you replace any of them.
3. Read the neighbouring tests and the project's test utilities folder. Reuse its fixtures and helpers.

## The rules

### 1. Every test names the break it catches

Before you write the body, answer: which production change would make this test fail, and is that change a bug or a decision?

| Your answer | Do |
|---|---|
| A wrong branch, a missing side effect, a wrong argument, a boundary, a broken contract | Write the test |
| You can't name one | Redesign the test around something a caller can observe |
| "The source text changed" | Run the code and assert what it does |
| Only a deliberate decision (a constant, wording, private structure) | Change detector: test the behaviour that depends on the decision |

### 2. Derive expected values by hand

An expected value computed by the code under test, or by its helpers, passes whatever the code does. Use literals and hand-checked fixtures. A table of inputs with literal expected outputs is the best shape.

```ts
// Mirror assertion: the same builder makes both sides, so it can't fail
const expected = buildSearchQuery({ tag: "urgent" });
expect(buildSearchQuery({ tag: "urgent" })).toBe(expected);

// Hand-derived literal
expect(buildSearchQuery({ tag: "urgent" })).toBe('tag:"urgent"');
```

A snapshot written by the first run is a mirror too, until someone reads it line by line and agrees with it.

### 3. No change detectors

A test that only fails when someone changes a decision on purpose fires on every redesign and sleeps through bugs. Not `expect(MAX_RETRIES).toBe(5)`, but "a failing call is tried 5 times and a 6th attempt never happens". Exact message wording counts as a decision unless the spec fixes that wording for users.

### 4. Behaviour, not text

Reading a script, config or doc and asserting it contains a line proves only that the file is the file. Run the script with controlled input and assert its output, side effects or exit code. Prose written for people earns no test.

### 5. Test your boundary, not the framework

Test the contract your code makes: the route you register, the query you build, the payload you send. Don't test that the router calls a handler, that the state hook updates, or that the schema library parses a valid object; that's the library's job. If a library surprised you, write one narrow test named after the assumption it pins down. Constructors, getters, constants and plain forwarding earn a test only when they validate, normalise, default, derive or cause a side effect. Otherwise assert the first result a caller can see.

### 6. The mock earns no assertions

An assertion on a mock passes when the mock is there and fails when it's gone. It says nothing about your code.

```ts
expect(screen.getByRole("navigation")).toBeVisible();      // real behaviour
expect(screen.getByTestId("sidebar-mock")).toBeVisible();  // tests the mock
```

If the mock is what you're checking, remove the mock or delete the assertion. Call checks (`toHaveBeenCalledWith`) are fine only when the call is the contract: the email that must be sent, the payment that must not be charged twice.

### 7. Mock at the right level, and make doubles specific

- List every side effect of the real method before you replace it. Mock the slow or external part below the one your test depends on, and keep the rest real.
- Not sure? Run the test against the real code first and see what actually has to happen.
- When arguments, call counts or order are part of the contract, assert them. A fake that accepts anything verifies nothing.
- Give each branch (success, error, malformed) its own fixture, so the wrong branch can't pass the test.
- Your runtime may be newer than the one the repo supports (`engines`), so write tests that pass on all of them. Keep a fake's timing: `dns.lookup`, `fs` and socket callbacks never run synchronously, and a fake that calls back at once (`setImmediate` fixes it) threw on Node 22 but passed on 24. Don't anchor a match on stderr: Node 22 prints an `ExperimentalWarning` for `node:sqlite` first, Node 24 doesn't, so `/^Usage:/` failed there. Match the line, not the start.

```ts
// Too high: the real discoverAndCacheTools writes a config file that the
// duplicate check under test reads. Mocked away, the test proves nothing.
vi.mock("./tool-catalog", () => ({ discoverAndCacheTools: vi.fn() }));

// Right level: mock only the slow server start; the config write stays real
vi.mock("./server-manager");
```

### 8. Mirror real data completely

A mocked response has every field the real one has, not only the ones this test reads. A partial mock passes while the code downstream reads a missing field and breaks in production. Build fixtures from the real type: a fixture that needs `as unknown as User` to compile is incomplete.

### 9. Test-only methods live in test utilities

A `reset()`, `destroy()` or `setForTest()` that only tests call does not belong on a production class. If it's called only from test files, or the class doesn't own that resource's lifecycle, move it to the project's test utilities.

### 10. Prefer real components over complex mocks

Switch to a test with the real collaborators (an in-memory store, a temp directory, a local server on port 0) when:
- the mock setup is longer than the test logic,
- the mock misses methods the real thing has,
- tests break whenever the mock changes.

"Must mock everything" means the code is too coupled: pass the dependency in.

### 11. The mutation check

Before you finish a test file, change the production code in your head. For each realistic mutation, at least one test must fail:

- a wrong constant or argument,
- the wrong branch taken,
- a missing state change or side effect,
- an empty or default return,
- missing validation for zero, empty, null, unauthorised or malformed input.

A mutation nothing catches is an unprotected behaviour, or a test that can't fail. A builder in doubt makes the mutation for real, runs the one test, sees it fail, puts the code back, and checks with `git diff` that only the intended changes remain. QA does the check by reading only: QA never edits the code under test.

## If you're building

- Run rule 1 and rule 2 on every test before you write its body.
- Put new test helpers and cleanup in the test utilities folder, never on a production class.
- In `open_pull_request`, each `criteria` evidence names a test that would fail if that criterion broke.

## If you're QA

- You change test files only. A test-only method you need belongs in a test utility, not in the code.
- Give each case the builder skipped (error, malformed, empty) its own fixture, so one fixture can't satisfy two branches.
- Run the mutation check against the acceptance lines. If no mutation of the code behind a criterion makes one of your tests fail, that criterion isn't tested yet.
- A weak builder test isn't yours to delete. Add the strong one beside it and name the weak one in `report_tests` `notes`.

## If you're reviewing (read-only)

You read the diff and the files; you don't edit or run anything. For each changed test, look for these tells:

| Problem | How it shows in a diff |
|---|---|
| Mirror assertion | `expected` built by calling the function under test or a helper it uses; a loop or builder that hides the expected value; a new snapshot file nobody could have checked by hand |
| Change detector | `expect(SOME_CONSTANT).toBe(...)`; a full error sentence asserted where the spec fixes no wording; assertions on private fields |
| Text, not behaviour | A test that reads a source, config or doc file and uses `toContain` or a regex on it; a test that a removed symbol stays removed |
| Framework test | The test would still pass with the change's code deleted and only the library left |
| Mock assertion | `getByTestId("...-mock")`; `expect(mockFn).toHaveBeenCalled()` as the only assertion when the call isn't the contract |
| Wrong mock level | A whole module mocked when the code under test reads one of its side effects |
| Partial mock | An object literal with two fields cast with `as Type` or `as unknown as Type` |
| Test-only method | A new public method in production code; search the repo and every caller is a test file |
| Mock outgrowing the test | Setup is more than half the test; chains of `mockImplementation` |
| Unprotected behaviour | A realistic mutation from rule 11 that no test in the diff would catch |

Severity: `required` (axis `correctness`) when the weak test is the only evidence for an acceptance line, since that line is then unproven; say which mutation slips through. A test-only method on a production class is `required` on axis `architecture`. Otherwise `optional`. Check the rest of the suite first: a strong test elsewhere may already cover it.

Not a problem: a request-in, response-out test beside a test that starts the server. Cubicle's sandbox blocks ports, so the portless one is often the only test that ran; it is deliberate, not duplication.

## Red flags

- The setup and the assertion share the same object, so they're equal by construction.
- The test can fail only through a crash or a missing selector.
- It fails on every deliberate change and never on an accidental one.
- It exists for coverage and checks no outcome or side effect.
- "Mocking just to be safe."
- You can't explain why the mock is needed.
- You can't answer "no" to: are we testing the behaviour of a mock?

## Done when

- Every new or changed test names the break it catches, and its expected values are literals or hand-checked fixtures.
- No assertion checks only that a mock exists or was called (unless the call is the contract), no fixture is partial, no production class gained a test-only method.
- Each realistic mutation from rule 11 fails at least one test.
- Builder: each `criteria` evidence names such a test. QA: `report_tests` `notes` say which behaviours you mutation-checked. Reviewer: every tell you found is a finding with the file, line and the mutation it lets through.
