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

### What's next

1. **Version 2 of the tasks** has no signposts in the fixture, subtler traps (authorization on `/orders/:id`, SSRF, unbounded queries, focus handling), multi-file changes, and a run on a cheaper builder model, where mistakes are more likely. Every task keeps its good and trap-falling solutions, so the checks stay honest. The tasks are chosen for realism, not to favour either mode, and the results get published either way.
2. **Cut the overhead.** Skip the lead's planning turn for a request that's clearly one task, and offer cheaper models for the lead and checkers.
