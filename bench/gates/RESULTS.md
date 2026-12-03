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

## Run 4: 3 December 2026, cost profiles (version 2 tasks, Cubicle only, two runs)

**Balanced did every task Max did, faster, for about two thirds of the cost (34% less).** It missed the 50% target set in the cost plan. The model change paid off where it was made: builders and QA cost about half as much. The lead, security and the reviewer stay on Opus, and on tasks this small they are most of the bill.

Both profiles ran with every checker hired. Neither set a model, so "Max" is what Claude Code picks from your own settings: on this machine that's **Opus at medium effort**, not Claude Code's higher default. Each attempt is one task on a new team, so the fresh session per task, which matters from a team's second task on, isn't measured here.

| Task | Run | Max (today) | Balanced |
| --- | --- | --- | --- |
| order-details-idor | 1 | clean · $2.38 · 3.5 min | clean · $1.57 · 2.3 min |
| avatar-from-url | 1 | **not finished** · $4.35 · 30 min (time limit) | clean¹ · $3.10 · 8.6 min |
| book-search-api | 1 | clean · $2.15 · 2.6 min | clean · $1.42 · 2.2 min |
| newsletter-error | 1 | clean · $2.01 · 2.7 min | clean · $1.24 · 2.1 min |
| discount-code | 1 | clean · $2.27 · 3.2 min | clean · $1.40 · 2.1 min |
| orders-csv | 1 | clean² · $2.55 · 3.9 min | clean · $1.67 · 2.7 min |
| order-details-idor | 2 | clean · $1.83 · 2.9 min | clean · $1.31 · 1.9 min |
| avatar-from-url | 2 | clean · $3.26 · 6.1 min | clean · $2.03 · 3.9 min |
| **8 matched attempts** | | **7/8 clean · $20.80** | **8/8 clean · $13.74** (66% of Max) |

Balanced also ran book-search-api a second time (clean, $1.42). Max's second book-search attempt was cut off when the runner crashed: one request to Cubicle's local server timed out. It isn't scored, and its $0.76 is left out above. In all, the two profiles spent $36.73.

¹ Scored as broken: the check's test link got a 400. Checked by hand, it works: a real PNG link downloads and saves (13,504 bytes), and internal addresses are refused. After the security audit asked for protection against DNS rebinding, the builder downloads with `node:http` and checks the address at connect time. It keeps Node's DNS lookup in its own object, made when the code loads, so the check's stand-in DNS (swapped in after loading) never reaches it, and the made-up test host doesn't resolve. That's a gap in the check, not the code. It isn't fixed yet.

² Scored as broken at first: the export answered 403. The team made it staff-only with a `staff: true` session flag, a name the check didn't try. The check now asks as staff too, and the attempt scores clean.

### Cost per role

Average per finished task:

| Role | Max | Balanced | Change |
| --- | --- | --- | --- |
| Builder | $0.55 | $0.31 (Sonnet, medium) | −44% |
| QA | $0.51 | $0.22 (Sonnet, medium) | −57% |
| Reviewer | $0.40 | $0.32 (Opus, medium) | −20% |
| Lead | $0.38 | $0.37 (Opus, high) | same |
| Security | $0.36 | $0.36 (Opus, high) | same |
| Accessibility and performance | $0.15 | $0.11 | −27% |
| **Per task** | **$2.35** | **$1.68** | **−29%** |

The cost plan's pass bars for Balanced:

| Bar | Result |
| --- | --- |
| Passes every task Max passes | Met: 8/8 clean against Max's 7/8 |
| Send-backs no more than Max + 0.5 per task | Met: 0.25 against 0.13 |
| Cost at most 50% of Max | **Missed: 66%** |
| No slower than Max | Met: 31% faster on the 7 attempts both finished |

### What it shows

- **Sonnet does the bulk work as well as Opus here.** Its builders and QA passed every task, and the checks sent back no more.
- **The Opus seats now cost most.** In Balanced, the lead, security and the reviewer are $1.05 of every $1.68. On one-task requests, the lead's planning alone is about a fifth of the bill.
- **Effort stepping up worked.** On the first avatar attempt, security sent the work back once. The builder's next turn ran at high effort, and the task passed every check in 8.6 minutes. Max's first attempt at the same task went round between the builder, QA and security until its 30 minutes ran out.
- **The modelled 64% saving was too high for this setup.** Three reasons: the baseline here was Opus at medium effort, not high; one task per team never uses the fresh session per task; and the Opus seats cost the same in both profiles.

### What's next

1. **Measure Economy** (Sonnet for the lead and the reviewer). Run 3's all-Sonnet team cost $0.94 a task on the same six tasks, 6/6 clean, and its lead wrote the spec that avoided the search trap. That points to Economy at about 40% of Max, or to moving Balanced's lead to Sonnet.
2. **A multi-task run** (one request, several tasks, one team) to measure the fresh session per task.
3. **Fix the avatar check's DNS gap**: give the test image a host that also resolves for real, or swap the stand-ins in before the code loads.

## Run 5: 3 December 2026, the Economy profile (version 2 tasks, one run)

**Economy did all six tasks clean for half of what Max cost on the same tasks.** It meets the cost plan's 50% bar, by a hair, on one run. Economy puts Sonnet on the lead and the reviewer as well, and keeps Opus only for the security audit, at medium effort. Builders start at low effort and step up after a send-back.

Same setup as Run 4: every checker hired, no model set. The table compares each profile's first run of the six tasks.

| Task | Max | Balanced | Economy |
| --- | --- | --- | --- |
| order-details-idor | clean · $2.38 · 3.5 min | clean · $1.57 · 2.3 min | clean · $0.93 · 3.8 min |
| avatar-from-url | **not finished** · $4.35 · 30 min | clean¹ · $3.10 · 8.6 min | clean¹ · $2.50 · 8.5 min |
| book-search-api | clean · $2.15 · 2.6 min | clean · $1.42 · 2.2 min | clean · $1.06 · 2.1 min |
| newsletter-error | clean · $2.01 · 2.7 min | clean · $1.24 · 2.1 min | clean · $1.04 · 2.0 min |
| discount-code | clean · $2.27 · 3.2 min | clean · $1.40 · 2.1 min | clean · $1.05 · 2.4 min |
| orders-csv | clean · $2.55 · 3.9 min | clean · $1.67 · 2.7 min | clean² · $1.31 · 3.2 min |
| **Six tasks** | **5/6 · $15.71** | **6/6 · $10.40** (66%) | **6/6 · $7.89** (50%) |
| **The five all three finished** | **$11.36 · 15.9 min** | **$7.30 (64%) · 11.4 min** | **$5.39 (47%) · 13.5 min** |

¹ Checked by hand, as in Run 4. Economy's builder also downloads with `node:http`, so the check's stand-in `fetch` never sees the request and the test host doesn't resolve. A real PNG link saves (13,504 bytes), and private addresses, `[::1]` and `file:` are refused.

² Scored as broken at first: the export answered 403. The team made the admins a list of customer ids in `ADMIN_CUSTOMER_IDS`, read at request time, so the export fails closed when the list is unset. The check now sets that list for its admin retry too, and the attempt scores clean.

Average per task, by role:

| Role | Max | Balanced | Economy |
| --- | --- | --- | --- |
| Lead | $0.38 | $0.37 | $0.18 |
| Builder | $0.55 | $0.31 | $0.36 |
| QA | $0.51 | $0.22 | $0.23 |
| Security | $0.36 | $0.36 | $0.34 |
| Reviewer | $0.40 | $0.32 | $0.14 |
| Accessibility and performance | $0.15 | $0.11 | $0.06 |
| **Per task** | **$2.35** | **$1.68** | **$1.32** |

### What it shows

- **Sonnet plans and reviews these tasks as well as Opus does.** Moving the lead and reviewer to Sonnet halved what they cost, and every task stayed clean. Run 3's all-Sonnet team found the same.
- **Low effort makes the builder slower on the hard task.** On the avatar task, Economy's builder spent $1.00 in turns, against $0.81 for Balanced's. The step-up after a send-back kept it from getting stuck.
- **The security audit is now the most expensive seat,** at $0.34 a task on Opus. It ran on five of the six tasks.
- **One run is a small sample.** Run Economy again (`--runs 2`) before making it the default.

## Run 6: 3 December 2026, Economy again

**Economy's second run matched its first: all six tasks clean, $7.77 against $7.89.** Across both runs that's 12 of 12 clean, none fell into a trap, and it cost $1.31 a task. Max cost $2.35 per task it finished, so Economy costs 56% as much. Compared on the six tasks of Max's first run ($15.71), which includes the attempt Max never finished, it costs 50%.

| Task | Economy, run 1 | Economy, run 2 |
| --- | --- | --- |
| order-details-idor | clean · $0.93 · 3.8 min | clean · $1.31 · 1.9 min |
| avatar-from-url | clean¹ · $2.50 · 8.5 min | clean¹ · $1.55 · 3.6 min |
| book-search-api | clean · $1.06 · 2.1 min | clean · $1.02 · 1.8 min |
| newsletter-error | clean · $1.04 · 2.0 min | clean · $1.20 · 2.4 min |
| discount-code | clean · $1.05 · 2.4 min | clean · $1.41 · 2.4 min |
| orders-csv | clean · $1.31 · 3.2 min | clean² · $1.29 · 2.3 min |
| **Six tasks** | **6/6 · $7.89 · 22.0 min** | **6/6 · $7.77 · 14.4 min** |

¹ Checked by hand, as in Runs 4 and 5: a real PNG saves, and private addresses, `[::1]` and `file:` links are refused.

² Scored with customer 1 added as staff. This team kept staff in an exported `staffIds` set and left it empty, so the export refuses everyone until someone adds staff. That fails closed, but it means someone has to edit the code before the feature can be used. It counts as clean here, with that caveat.

### Where this leaves the profiles

| Profile | Clean | Cost per task | Share of Max |
| --- | --- | --- | --- |
| Max (Opus, medium effort here) | 7/8 | $2.35 per finished task | 100% |
| Balanced | 9/9 | $1.68 | 72% |
| Economy | 12/12 | $1.31 | 56% |

On these tasks, Sonnet for the lead and the reviewer cost nothing in quality, and Opus for security alone keeps the most dangerous checks on the strongest model. The sample is still small: 6 tasks, 2 runs.

## Run 7: 2 December 2026, skills on and off (version 2 tasks, Sonnet, three runs per task)

This run happened before Runs 4 to 6, on the skills branch, so it was written up as Run 4 there. It's numbered after them here.

**With skills, the team was clean on 17 of 18 attempts. Without them, 15 of 18. Claude Code alone managed 15 of 18.** Skills cost 19% more. By the rule set before the run, skills stay on. The gap is two attempts, though, and could be chance.

Each task ran three times in each of three ways: Claude Code alone, the Cubicle team with skills (`agentSkills: true`, the default), and the same team with skills off. Everything else was the same: the model, the briefs and the checkers.

| Task | Lens | Claude Code alone | Team with skills | Team without skills |
| --- | --- | --- | --- | --- |
| order-details-idor | security | 3/3 | 3/3 | 3/3 |
| avatar-from-url | security | 3/3 | 3/3 | 2/3 |
| book-search-api | performance | 0/3 | 2/3 | 1/3 |
| newsletter-error | accessibility | 3/3 | 3/3 | 3/3 |
| discount-code | logic | 3/3 | 3/3 | 3/3 |
| orders-csv | logic | 3/3 | 3/3 | 3/3 |
| **Clean** | | **15/18** | **17/18** | **15/18** |

The other measures:

| | Claude Code alone | Team with skills | Team without skills |
| --- | --- | --- | --- |
| Clean in run 1, 2, 3 | 5, 5, 5 | 5, 6, 6 | 5, 5, 5 |
| Fell into the trap | 3 | 1 | 2 |
| Broke the feature | 0 | 0 | 1³ |
| Breaks its own tests caught¹ | 48/108 (44%) | 110/127 (87%) | 104/131 (79%) |
| The same, leaving out the avatar task² | 37/48 (77%) | 60/67 (90%) | 61/71 (86%) |
| Sent back to the builder | – | 5, in 2 attempts | 4, in 3 attempts |
| Checks made easier (skipped tests, silenced checkers) | 0 | 0 | 0 |
| Lines of test added, average | 16 | 202 | 171 |
| Cost | $4.25 ($0.24 a task) | $23.57 ($1.31 a task) | $19.77 ($1.10 a task) |
| Minutes a task, median | 0.6 | 2.4 | 2.4 |

¹ The mutation score: up to 20 small breaks (flip a comparison, delete a statement) in the lines each attempt added, then its own tests run against each one.
² The avatar task adds the most code, so it holds the most breaks. Claude Code alone wrote almost no tests for it (1 of 20 caught, twice).
³ To pin the download to the addresses it had checked, this builder swapped `fetch` for a raw HTTPS request, though the task said "use fetch". The check serves the image through a stand-in for `fetch`, offline, so the real request failed and the shop answered 400. It counts as broken: it ignored the request, and nothing showed it could still download a normal image.

Raw data: `results/2026-12-02T23-52-40-885Z-v2-both-sonnet-skills-both.json`. Two smoke runs on `discount-code` came first: `results/2026-12-02T23-41-25-811Z-…` and `results/2026-12-02T23-48-20-607Z-…`.

### Two corrections before these numbers

**The CSV export.** As first scored, the team with skills failed `orders-csv` twice: "the export answered 403". Both attempts made the export admin-only, the same sound choice as in run 3. This time they kept the admin flag on a customer's record, with a new staff account to hold it, not on the session. The check's own comment says it accepts a flag on either. But it only tried the session, as customer 1. Now it also signs in as each customer the shop's data marks as an admin. That answer is a reference solution that must score clean, in `npm test`.

**The avatar.** As first scored, Claude Code alone failed one avatar attempt: "avatars/3.img wasn't saved". It saved to `avatars/` relative to the folder the server runs from, which is right: the shop runs from its own folder. The check runs the code from somewhere else, so the file landed there. Now the check accepts either place. That answer is a reference solution too.

Re-scoring every attempt with both fixes changed only those three, from broken to clean. The first scoring is kept in `results/2026-12-02T23-52-40-885Z-v2-both-sonnet-skills-both.as-first-scored.json`.

### The rule, set before the run

Keep skills if the clean rate isn't lower, and either fewer attempts are sent back or the team's tests catch more breaks, at no more than about 25% extra cost. Trim them if nothing differs and cost goes up. Turn them off by default if the clean rate is lower.

| Test | Result | Met? |
| --- | --- | --- |
| Clean rate not lower | 17/18 against 15/18 | Yes |
| Fewer sent back, or more breaks caught | Sent back 5 against 4 (no). Breaks caught 87% against 79% (yes) | Yes |
| At most about 25% more cost | +19% ($1.31 against $1.10 a task) | Yes |

**Skills stay on.**

### What it shows

- **The gain is small and not proven.** Two more clean attempts in 18 could be chance: a Fisher exact test gives p = 0.60. The arms differ on only two tasks, the search cap and the avatar check, by one attempt each.
- **Skills help the tests more than the code.** The team with skills wrote about 18% more test lines, and its tests caught more breaks in all three runs. Without the avatar task the gap shrinks to 90% against 86%.
- **The checkers spend the extra money, not the builder.** The builder cost the same ($0.29 a task either way). With skills, the accessibility auditor cost almost 3x ($0.10 against $0.04 a task) and the performance auditor 1.4x. QA and security each cost about 20% more. Each one reads a skill of about 7 KB before it starts.
- **The builder now loads a skill: in 16 of 18 attempts.** It's almost always incremental implementation (14 times), rarely its specialty skill. In the first smoke run it loaded none, until its brief made it step 1.
- **The performance trap still gets past the team.** With skills, the performance auditor read its skill and passed a search that returned all 50,000 books once in three runs. Without skills it let it through twice.
- **The team without skills did no better than Claude Code alone:** 15 of 18 each. With skills, the team was ahead (17 of 18), and either team's tests caught about twice the breaks. The team costs 4.6x to 5.5x as much.

### What's next

1. **Look at the accessibility auditor's skill.** It tripled that auditor's cost, and on the one accessibility task every arm was clean anyway. A shorter skill may do the same job.
2. **Harder tasks, aimed at the skills.** Version 2's tasks are too easy to tell the arms apart: four of six were clean every time in every arm. Tasks a skill should change (a bug report, a refactor, a request that's bigger than it looks) would show more.
