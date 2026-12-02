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

### What it shows

- **The routing works.** Each task got the auditors its change needed (security for the search and invoice tasks, accessibility for the button and form, performance for the orders page), and nothing more.
- **This version of the benchmark is too easy to tell the modes apart.** The fixture signposts the safe path: its README says to batch customer lookups, and `escapeHtml` says to use it on anything from a request. Sonnet follows the signs. A benchmark both sides ace measures nothing about the checkers.
- **Cubicle's overhead is real and measurable.** The lead's planning costs $0.40–0.75 per task, 40–50% of the team's spend on these one-file changes. For small requests that's the first thing to cut.

### What's next

1. **Version 2 of the tasks** has no signposts in the fixture, subtler traps (authorization on `/orders/:id`, SSRF, unbounded queries, focus handling), multi-file changes, and a run on a cheaper builder model, where mistakes are more likely. Every task keeps its good and trap-falling solutions, so the checks stay honest. The tasks are chosen for realism, not to favour either mode, and the results get published either way.
2. **Cut the overhead.** Skip the lead's planning turn for a request that's clearly one task, and offer cheaper models for the lead and checkers.
