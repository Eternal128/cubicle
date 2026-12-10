---
name: flaky-tests
description: Finds and fixes tests that pass and fail on the same code: measure the flake rate, sort the cause (timing, clock, randomness, shared state, order, parallel runs, time zone and locale), trace it to the source, and fix it with condition waits, injected clocks, seeded randomness and isolated state, never retries, longer timeouts or skips. For QA, the testing builder and the devops builder. Use when a test fails only sometimes, only in CI, only in the full suite, only in parallel, or only on some machines.
---

# Flaky Tests

> Cubicle's edition of `condition-based-waiting.md` and `root-cause-tracing.md` from obra/superpowers (MIT), with the async and timer parts of `javascript-testing-patterns` from wshobson/agents (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

A test that passes and fails on the same code: sometimes red in CI, red only with the full suite, red only in parallel, red near midnight or on another machine. A flaky test is a bug, in the test or in the code. `debugging-and-error-recovery` covers debugging in general; this skill is for failures that don't repeat on demand.

Cubicle's rule for every test: deterministic. No network, no sleeps on wall-clock time, the clock injected.

## Before you start

1. Keep the evidence: the test's full name, the exact error, where it failed (CI from `get_pr_checks`, or locally), and what ran with it.
2. Find the runner's flags for running one test by name, repeating it, shuffling order and turning parallel runs off. Read its `--help` or docs inside `node_modules`. Use only what's installed; never install a plugin for this.
3. Read the test and the code it calls. Look for the causes in the table below before you run anything.

## 1. Reproduce and measure

Make the flake fail on demand and know its rate, so you can prove the fix later.

- **Repeat the one test.** Examples: `npx vitest run test/queue.test.ts -t "drains in order" --repeats=50` (recent Vitest; older versions take `{ repeats: 50 }` as a test option), `npx playwright test e2e/login.spec.ts --repeat-each=50`, `go test -run TestDrain -count=100 ./queue`. No repeat flag? Wrap the test in a temporary loop inside the test file and remove it before you commit.
- **Change what runs around it.** Alone, then with its whole file, then the full suite. Shuffled order (`--sequence.shuffle` in Vitest, `--randomize` in Jest, `-shuffle=on` in Go). Parallel off (`--no-file-parallelism`, `--runInBand`, `--workers=1`), then on.
- **Write down the rate**: "7 failures in 50 runs, only with the full suite".

Fails alone: the cause is inside the test or the code. Fails only with others: shared state or order. Fails only in parallel: a shared resource. Fails only in CI: speed, time zone, locale or environment.

## 2. Sort the cause

| Cause | Signs in the code |
|---|---|
| Timing | `setTimeout` or sleep in a test, a missing `await`, a promise nobody waits for, an assertion right after firing an event |
| Clock | `Date.now()`, `new Date()`, `performance.now()` read directly; month ends, leap days, daylight saving changes |
| Randomness | `Math.random`, UUIDs, unseeded data generators, picking "any" item |
| Shared state | Module-level caches and singletons, mocks or spies not restored, env vars changed and not reset, database rows left behind |
| Order | A test that only passes after another one set something up |
| Parallel runs | The same temp file, fixed port, database name or output folder used by two workers |
| Environment | Time zone, locale, sort order of `readdir` or object keys, float rounding |
| Leaks | A server, timer or file handle left open, so the next test starts in a busy state; work the code started and didn't await (a background send, a queued job) still running when its test ends, so its logs, errors and writes land in the next one. The code needs a way to wait for it (a `drain()` the test awaits) |
| Network | A real HTTP call, DNS lookup or external service |

## 3. Trace it back to the source

The place a flake shows up is rarely where it starts. Don't fix where the error appears.

1. **Observe the symptom**: "`git init` failed in `packages/core`".
2. **Find the immediate cause**: the line that did it.
3. **Ask what called it, and with what value.** Walk up the call chain one level at a time.
4. **Keep going until you find the original trigger**: for example, a test read `context.tempDir` before `beforeEach` set it, so it was `""`, and an empty `cwd` means the current folder: the source tree.
5. **Fix it at the source**: there, `tempDir` became a getter that throws if read before setup.

Can't trace it by reading? Log before the risky operation, not after it fails:

```ts
console.error("DEBUG init", { directory, cwd: process.cwd(), stack: new Error().stack });
```

Use `console.error` (a test logger may be silenced), run the one test, read the stack for the test file and line that triggered it, then remove the log.

**Finding which test leaves a mess behind**: run the test files one at a time with the project's runner and check after each one whether the stray file or state appeared (`git status`). The first file that leaves it is the polluter.

After the source fix, add a check at each layer the bad value crossed (refuse an empty directory, refuse a path outside the temp root), so the same bug can't come back another way.

## 4. Fix it

### Wait for the condition, not for time

```ts
// Guessing
await new Promise((r) => setTimeout(r, 50));
expect(getResult()).toBeDefined();

// Waiting for the thing you care about
await waitFor(() => getResult() !== undefined, "result to be set");
expect(getResult()).toBeDefined();
```

Best is to await the promise or event itself. If you must poll, use the project's helper or a small one with these rules: read fresh state inside the loop, poll about every 10 ms (not 1), and always stop at a timeout with an error naming what it waited for. That isn't a sleep: it ends the moment the condition holds, and the timeout is only a failure limit, never the expected path.

### Take control of time

Never test timed behaviour (debounce, retry backoff, expiry) with a real delay.
- **Inject the clock**: the code takes a `now: () => number` or a clock object, and the test passes a fixed one it moves by hand. Prefer this; it's how Cubicle's own code works.
- **Fake timers** when the code uses timers directly:

```ts
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("retries a failed call after 1 second", async () => {
  startRetry(alwaysFails);
  await vi.advanceTimersByTimeAsync(999);
  expect(attempts()).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(attempts()).toBe(2);
});
```

  Use the async variant when promises run between timers, or the callbacks never fire. Set a fixed date with `vi.setSystemTime(new Date("2026-03-29T00:30:00Z"))`. Jest has the same calls on `jest`.

### Fix randomness

Inject the random source, or seed the generator (`faker.seed(42)`) in the setup. Assert properties ("every id is unique") rather than values you didn't choose. If the test generates random input, print the seed on failure so the case can be replayed.

### Isolate every test

- Each test makes its own data and cleans it up. No test relies on another having run.
- Restore mocks, spies and timers in `afterEach` (`vi.restoreAllMocks()`); save and put back any env var you change.
- A fresh temp directory per test, `mkdtemp(join(tmpdir(), "queue-"))`, removed in `afterEach`. Never write into the repo.
- Listen on port 0 and read the port you got. Never a fixed port.
- One database, schema or file name per worker or per test, not a shared one.
- Close servers, handles and intervals you open.

### Pin time zone and locale

- Pass them explicitly where the code formats: `new Intl.DateTimeFormat("en-GB", { timeZone: "UTC" })`, `a.localeCompare(b, "en")`.
- Or set them once in the runner's setup file, the way the project already does.
- Add one test in a non-UTC zone and one across a daylight saving change on purpose, so the zone handling is tested, not just avoided.
- Sort with an explicit comparator; never rely on the order of `readdir` or a hash map.

## 5. Prove the fix

Run the same repeat command as in step 1. A flake that failed 1 in N runs needs 3N runs in a row with zero failures: 1 in 20 needs 60, 1 in 50 needs 150. Then run the full suite once, shuffled if the runner can. Put both commands and their counts in your evidence.

Never made it fail locally, even with the changes from step 1 and a time zone set in the runner's setup file? Fix the causes step 2 finds in the code, and say plainly in your evidence that the flake was not reproduced here, so the fix is unproven until CI has run it many times.

## What never to do

- Retry until green: no `retries`, `retryTimes` or re-run step added to hide it.
- Raise a timeout to make it pass. A longer timeout only makes the race rarer.
- Add a sleep or a fixed delay.
- Skip, quarantine or delete it. Cubicle counts that as lowering the bar. If the fix is outside your task, leave it running and report it so the lead can make it a task.
- Call it "just flaky" and move on.

## If you're building

Testing or devops builder: fix the cause at the source, in the test or the code. If the code reads the clock or randomness directly, inject it. In `open_pull_request`, put the cause and the fix in `body`, the failure rate before and the clean run count after, and the repeat command in `tested.commands`. A flake outside your task goes in the body's "noticed but not touching" list, or to the lead with `send_message`: test name, rate, suspected cause.

## If you're QA

You change test files only. If the flake is in the test, fix the test and say why in `notes`. If it's in the code (a direct clock read, an unawaited promise, a fixed port), don't patch the code: report it as a failure with `report_tests`, giving the test, the rate ("fails 7 of 50 runs with the full suite"), the cause and `file:line`.

## Red flags

- "It passed on re-run." That's the symptom, not a fix.
- A fix that changes a number (timeout, delay, retry count) and nothing else.
- A fix you can't explain in one sentence naming the cause.
- No repeat run before or after.

## Done when

- The cause is named, traced to its source and fixed there.
- The repeat run is clean for 3N runs (or you said the flake never reproduced), and the full suite passes.
- No retry, longer timeout, sleep or skip was added.
- The rate before, the run count after, and the commands are in the PR body or the `report_tests` notes.
