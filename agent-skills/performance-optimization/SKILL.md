---
name: performance-optimization
description: Finds and fixes what makes code slow, honestly: N+1 queries, unbounded work, sequential awaits, bad caching, heavy bundles, needless re-renders, with no invented numbers. For the performance auditor (findings via submit_review) and any builder on a performance task. Use when a change could affect speed or a task asks to make something faster.
---

# Performance Optimization

> Cubicle's edition of `performance-optimization`, its `optimization-patterns.md`, `references/performance-checklist.md` and the `web-performance-auditor` persona from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- You're the performance auditor and a task that could affect speed has reached you.
- You're building a task whose goal is to make something faster or lighter.

Don't optimise without evidence of a problem.

## Before you start

1. `get_my_task`: read the goal and acceptance lines. What metric does the task care about?
2. **Name the stack** before advising: language, framework, rendering model (React, Vue, Svelte, Next.js, server-only, CLI, library). Don't suggest `React.memo` to a Vue app.
3. **Decide what kind of project it is.** Web checks (bundles, images, Core Web Vitals) apply only to code that runs in a browser. For libraries, CLIs and servers, focus on algorithmic cost, I/O, queries, unbounded work, concurrency and caching.

## Metric honesty

Never invent a number. You're reading code, or running the project's own commands, not measuring real users. Quote a timing or size only when a test, a benchmark, the build output, or a file in the repo actually shows it, and say where it came from. Without that, call it **likely impact**. A fake number is worse than none.

## What to check

**Data and I/O (any project)**
- **N+1**: a query or request inside a loop over rows. Fetch the relation in one query (join, include, batch load).
- **Unbounded work**: list endpoints without a limit and stable order, `SELECT *` on large tables, reading a whole file or result set into memory, loops whose size the user controls.
- **Sequential awaits**: independent calls awaited one by one. Run them together (`Promise.all` or the language's equivalent), with a cap on concurrency for large sets.
- **Repeated work**: the same call or computation per item or per request; a regex or parser rebuilt in a hot loop; quadratic `find` inside a loop where a map would do.
- **Blocking work**: heavy synchronous computation in a request handler or event handler.
- **Indexes**: filtering or sorting on an unindexed column. An index is a guess until a query plan shows it's used, and every index slows every write. Equality columns first, then range or sort.
- **Connection pools**: one per process, `instances x max` under the database limit. Exhaustion means something holds connections (long transactions, leaked clients); a bigger pool only moves the queue.

**Caching**
- Cache only what is expensive *and* read far more often than it changes.
- The key includes every input the response varies on: tenant, user, locale, permissions, feature flags. A key that omits the viewer serves one user's data to another.
- Every cache has a stated staleness window and one invalidation strategy (TTL, events or versioned keys), plus a size limit. An unbounded cache is a memory leak.
- Hot keys need stampede protection: coalesce concurrent misses into one in-flight load, or serve stale while one request refreshes.
- Never cache what must be fresh: balances, permissions, stock at checkout. Never cache an error as "not found".

**Web apps only**
- Core Web Vitals "good": LCP at most 2.5 s, INP at most 200 ms, CLS at most 0.1. Reason about them from code; you can't measure them here.
- Images: `width` and `height` set; the LCP image not lazy, with `fetchpriority="high"`; below-the-fold images `loading="lazy"`.
- Bundles: a heavy new dependency, a whole library imported for one function, no route-level code splitting for heavy features, blocking scripts without `defer`.
- Rendering: new objects or functions passed to children every render, duplicated state, long lists not virtualised, layout read then written in a loop. Memoising everything is its own cost.

## If you're auditing

You read; you never edit or run anything.
- Map severity: `critical` for a clear slowdown on a core path (an N+1 on every page load, blocking work on the main thread); `required` for a likely noticeable slowdown; `optional` for a contained improvement; `nit` for a micro-optimisation. Axis `performance`.
- Write each `issue` as likely impact with its reason ("one query per invoice row; a 500-row report runs 501 queries"), and give a concrete `fix`.
- What only a browser or profiler could confirm: write "manual: check with <tool>" and never call it verified.
- Problems that were already there get `outsideTask: true`.

## If you're building

1. **Baseline first**, with the project's own commands: an existing benchmark, a test that counts queries or calls, or build output that prints bundle sizes (for example `npm run build`). If none exists, add a test that counts queries or operations. Never assert on wall-clock time in a test.
2. **Change one thing.** Fix the bottleneck you found, nothing else. Three changes in one measurement can't be told apart.
3. **Re-measure the same way**: same command, same data, same conditions. Run it more than once if results vary; a gain inside the run-to-run spread isn't a gain.
4. **Keep or revert.**

   | Result | Action |
   |---|---|
   | Clearly better, tests green | Keep |
   | No change beyond noise | Revert. Neutral is a revert |
   | Worse | Revert |
   | Better, but a test went red | Revert. That's a regression |

5. **Correctness gates the number.** A win that skips validation, caches what must be fresh or drops a needed `await` is a bug.
6. **Report only numbers from commands you really ran.** Put before and after in the commit message or PR body, with the command. List reverted attempts in the PR body too, so nobody tries them again. If you couldn't measure, say so plainly.

Don't install or download tools to measure. If the project's own commands aren't enough, say what a human should measure.

## Red flags

- An optimisation with no evidence of a problem, or a number nothing you ran produced.
- A cache with no staleness window, no size limit, or a key missing the user.
- A pool size raised to fix exhaustion.
- Several optimisations measured as one.
- A "win" that needed a test changed, skipped or deleted.
- "It doesn't hurt, so keep it." Neutral code still costs maintenance.
- "Just cache it." Caching a cheap call adds a hop and a staleness bug.

## Done when

- **Auditor:** `submit_review` with the stack named in the summary, every finding marked as likely impact unless backed by a real number, fixes on every `critical` and `required`, unverified items marked manual, and at least one `doneWell`.
- **Builder:** `open_pull_request` with the baseline and result commands in `tested.commands`, before and after numbers you really measured, reverted attempts listed, and tests green.
