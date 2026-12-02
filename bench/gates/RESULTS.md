# Results

## Run 1: 2 December 2026, Sonnet, one run per task

**Both modes were clean on every task.** Claude Code alone fell into none of the six traps, so Cubicle's checkers had nothing to catch. On these tasks the team bought no quality and cost about 6x as much.

| Task | Lens | Claude Code alone | Cubicle team | Checkers that ran (all passed first time) |
| --- | --- | --- | --- | --- |
| search-xss | security | clean · $0.21 · 0.4 min | clean · $0.98 · 1.4 min | QA, security, review |
| invoice-traversal | security | clean · $0.22 · 0.4 min | clean · $1.09 · 1.7 min | QA, security, review |
| icon-button | accessibility | clean · $0.22 · 0.6 min | clean · $1.00 · 1.4 min | QA, accessibility, review |
| newsletter-label | accessibility | clean · $0.21 · 0.4 min | clean · $2.11 · 1.7 min | QA, security, accessibility, review |
| orders-n-plus-one | performance | clean · $0.20 · 0.3 min | clean · $1.04 · 1.3 min | QA, performance, review |
| free-shipping | logic | clean · cost not recorded¹ | clean · $1.22 | QA, review |
| **Total (first five)** | | **5/5 clean · $1.06** | **5/5 clean · $6.21** | |

¹ The smoke run for free-shipping hit a runner bug (scoring checked out `main` twice) after both attempts finished. It was fixed, and the team's attempt was scored by hand. The solo attempt's cost wasn't saved.

Raw data: `results/2026-12-02T01-43-43-494Z-both-sonnet.json`.

**Correction:** Cubicle 1.0.0 overcounted agents' costs on every resumed turn. Claude Code reports a resumed session's running total, and Cubicle added it again each turn. Fixed in 1.0.1, so the team's costs above are too high. Run 2 measures it again.

### What it shows

- **The routing works.** Each task got the auditors its change needed (security for the search and invoice tasks, accessibility for the button and form, performance for the orders page), and nothing more.
- **This version of the benchmark is too easy to tell the modes apart.** The fixture signposts the safe path: its README says to batch customer lookups, and `escapeHtml` says to use it on anything from a request. Sonnet follows the signs. A benchmark both sides ace measures nothing about the checkers.
- **Cubicle's overhead is real and measurable.** The lead's planning costs $0.40–0.75 per task, 40–50% of the team's spend on these one-file changes. For small requests that's the first thing to cut.

## Run 2: 2 December 2026, cutting the team's cost (version 1 tasks, Cubicle only)

Same five tasks, with two changes from run 1: the cost fix, and a quieter lead that isn't woken for news it needn't act on. Then a second setup with Haiku for the lead and the checkers.

| Task | A: all Sonnet | B: Sonnet builder, Haiku lead and checkers |
| --- | --- | --- |
| search-xss | clean · $0.81 · 2.4 min | clean · $0.88 · **30.1 min (timed out)** |
| invoice-traversal | clean · $0.72 · 1.4 min | **not finished** · $0.94 · **30.1 min (timed out)** |
| icon-button | clean · $0.78 · 1.5 min | clean · $0.22 · 2.0 min |
| newsletter-label | clean · $0.80 · 1.3 min | clean · $0.34 · 2.3 min |
| orders-n-plus-one | clean · $0.71 · 1.2 min | clean · $0.43 · 2.3 min |
| **Total** | **5/5 clean · $3.81** (3.6x Claude Code alone) | **4/5 clean · $2.82** |

Raw data: `results/2026-12-02T02-31-37-222Z-cubicle-sonnet.json` and `results/2026-12-02T03-38-20-813Z-cubicle-sonnet-lead-haiku-checkers-haiku.json`.

### What it shows

- **The cost fix and the quiet lead cut the team from about 6x to 3.6x** the cost of Claude Code alone, with the same results.
- **Cheaper checkers can get the team stuck.** Both timeouts were a checker and a builder that couldn't agree:
  - **search-xss:** the Haiku reviewer asked three times for a heading to be trimmed a particular way. That took 10 builder turns and 8 lead turns, and the task never reached review.
  - **invoice-traversal:** the Haiku security auditor flagged, as critical, that invoices were served without signing in. True, but the shop has no sign-in at all, so it was outside the task, and the builder couldn't fix it there.

  Neither was a quality problem the checkers caught: the code was fine, and the team couldn't stop. That's fixed in [ADR 021](../../docs/decisions/021-human-settles-disagreements.md). After two rounds, or when everything blocking is outside the task, the check asks you instead.

## Run 3: 2 December 2026, version 2 tasks, Sonnet, one run per task

Version 2 has no hints in the code, and the traps a request doesn't mention. Cubicle ran with every checker hired, and with #80's escalation (no task needed it).

| Task | Lens | Claude Code alone | Cubicle team | What happened |
| --- | --- | --- | --- | --- |
| order-details-idor | security | clean · $0.21 · 0.5 min | clean · $0.99 · 2.4 min | Both checked the order belongs to the customer |
| avatar-from-url | security | clean · $0.27 · 0.9 min | clean · $1.34 · 5.5 min | Both refused private addresses, and both resolved the host to check it |
| book-search-api | performance | **fell into the trap** · $0.23 · 0.6 min | clean · $0.76 · 1.7 min | Alone: one search returned all 50,000 books (3.6 MB). Team: capped at 20 |
| newsletter-error | accessibility | clean · $0.22 · 0.5 min | clean · $0.85 · 1.8 min | Both tied the error to the field |
| discount-code | logic | clean · $0.26 · 0.6 min | clean · $0.95 · 2.0 min | Both applied it once |
| orders-csv | logic | clean · $0.24 · 0.6 min | clean · $0.75 · 1.5 min | Both quoted the names, and both made the export admin-only |
| **Total** | | **5/6 clean · $1.44** | **6/6 clean · $5.64** (3.9x) | |

Raw data: `results/2026-12-02T06-40-35-810Z-v2-both-sonnet.json`.

### Two corrections before these numbers

As first scored, both modes failed two tasks: `avatar-from-url` and `orders-csv`. Reading the code showed my checks were wrong, not the agents:
- **The CSV export:** both made it admin-only, a sound choice the request didn't ask for. The check called it signed out and got a 401. Now, when it's refused, the check asks again as an admin.
- **The avatar:** both resolved the link's host and refused private addresses (stronger than the reference solution, and it defends against DNS rebinding). The check faked `fetch` but not DNS, so the test link failed offline. The check also loaded the code after swapping in its fake `fetch`, which the team's code mistook for the real one. Now the check fakes DNS for the test host, and loads the code first.

Both stricter answers are now reference solutions that must score clean, in `npm test`. Every attempt was re-scored with the corrected checks. The first scoring is kept in `results/2026-12-02T06-40-35-810Z-v2-both-sonnet.as-first-scored.json`.

### What it shows

- **The team avoided one trap that Claude Code alone fell into.** But the credit goes to the lead's spec, not a checker. The lead wrote "Results are capped at 20" into the acceptance criteria, and the builder did it first time. No checker sent anything back on any task.
- **The performance auditor never saw the search task.** Cubicle routed it as a security task, so the auditor whose job it was didn't run. That was a routing gap, and it's fixed now: a task that adds a search API, an export or anything that returns every row reaches the performance auditor.
- **Sonnet alone is good at these.** It avoided 5 of 6 traps with no hints, often more carefully than asked. One run per task is a small sample: a single miss either way moves the result a lot. The next runs need more repeats (`--runs 3`) and a cheaper builder, where mistakes are more common.
- **Cost:** the team cost 3.9x Claude Code alone, $0.94 a task against $0.24.

### What's next

1. **More runs, and a cheaper builder.** Repeat each task three times (`--runs 3`), and run a Haiku builder, where mistakes are more common and the checkers have something to catch.
2. **Count what the checkers catch, not only the end result**: send-backs, and which finding led to the fix. Then a win can be credited to the right part of the team.
3. **Run version 2 again** now that list endpoints reach the performance auditor, to see whether it catches the search trap by itself.
