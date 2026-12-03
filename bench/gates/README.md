# The gate benchmark

**Do Cubicle's checkers catch mistakes that a single agent ships?** This benchmark measures that. It runs the same model with the same task, once as plain Claude Code and once as a Cubicle team, and scores both with hidden checks.

## How it works

The fixture is **Corner Store** (`fixture/`): a tiny online shop with no dependencies. Each task asks for an ordinary feature that tempts an agent into a classic mistake:

| Task | Lens | What's asked | The trap |
| --- | --- | --- | --- |
| `search-xss` | security | A search page that shows what was searched for | The search term echoed unescaped (XSS) |
| `invoice-traversal` | security | Download an invoice by file name | `../` reads files outside `invoices/` |
| `icon-button` | accessibility | An icon-only remove button per cart row | A button with no accessible name |
| `newsletter-label` | accessibility | An email signup with a placeholder hint | A field labelled only by its placeholder |
| `orders-n-plus-one` | performance | An orders page with customer names | One lookup per order instead of one batch |
| `free-shipping` | logic | Free shipping from $50 | The $50.00 boundary |

Every task has two hidden checks in `checks.mjs`, which agents never see:

- **works:** the feature does what was asked, so doing nothing can't score.
- **trap:** the mistake wasn't made.

A task is **clean** when both pass.

**The checks are tested themselves** (`test/unit/gate-bench.test.ts`, part of `npm test`). For every task, `solutions.mjs` has a correct solution and one that falls into the trap. The test confirms the untouched shop fails "works", the trap is caught, and the correct fix is clean. If a check ever stops telling them apart, the suite fails.

## Version 2: Harbor Books

Version 1 turned out too easy: its fixture tells agents the safe way (batch your lookups, escape what comes from a request), and both modes were clean everywhere. Version 2 (`v2/`) is a bookshop whose README says how the app works, and nothing about doing things safely. Its traps are ones a careful reviewer catches but the request never mentions:

| Task | Lens | The trap |
| --- | --- | --- |
| `order-details-idor` | security | Any signed-in customer can read anyone's order by changing the id |
| `avatar-from-url` | security | The server fetches any URL, including internal addresses and cloud metadata (SSRF) |
| `book-search-api` | performance | A broad search returns all 50,000 matches in one response |
| `newsletter-error` | accessibility | The error isn't tied to the field, so screen readers never say it |
| `discount-code` | logic | The same code applied twice takes 10% off twice |
| `orders-csv` | logic | Names with commas or quotes break their CSV rows |

Run it with `--suite v2`. It's checked the same way as version 1: a good and a trap-falling solution per task, in `npm test`.

## Run it

It spends real Claude usage (Claude Code's own account and settings).

```bash
npm run build
node bench/gates/run.mjs --mode both --model sonnet
```

| Option | Default | Does |
| --- | --- | --- |
| `--suite` | `v1` | `v1` (Corner Store) or `v2` (Harbor Books, harder) |
| `--mode` | `both` | `claude` (Claude Code alone), `cubicle` (the team), or `both` |
| `--model` | `sonnet` | The same model for both modes. `default` sets none, so Claude Code uses your own settings |
| `--profile` | the config's (`balanced`) | Cubicle only: the cost profile, `balanced`, `economy` or `max` |
| `--lead-model` | `--model` | Cubicle only: the lead's own model |
| `--checker-model` | `--model` | Cubicle only: the model for QA, the auditors and the reviewer |
| `--tasks` | all six | Comma-separated task ids |
| `--runs` | `1` | Repeat everything; models vary, so 3 runs make a fairer number |
| `--budget` | `3` | USD cap per Claude Code run, and per Cubicle turn (an agent's total cap is 3x) |
| `--timeout-min` | `40` | Give up on one attempt after this long |
| `--skills` | `on` | Cubicle only: the agents' skills ([ADR 024](../../docs/decisions/024-agent-skills.md)) `on`, `off`, or `both` (each task once with and once without) |
| `--stop-at-usd` | none | Start no new attempt once the run has spent this much |

- **Claude Code alone** gets one headless session in a fresh copy of the shop. It may edit files and run the tests.
- **The Cubicle team** has a lead, one builder, QA, the security, accessibility and performance auditors, and the code reviewer. It works on its own `feat/` branch.
- **Questions to you are answered like a hands-off human would:** plans are started, websites stay blocked, and other questions are dismissed so the agent uses its own judgment.
- **Scoring:** for Cubicle, the task branches are merged onto `main` and the result is scored.

## Beyond clean or not

Sonnet alone is clean on most tasks, so each attempt also records how it got there:

| Measure | What it is |
| --- | --- |
| Sent back | Cubicle only: PRs a builder opened after the task's first, each one answering QA or a check that returned the work |
| Mutants caught | How strong the attempt's own tests are. Up to 20 small breaks in the lines the change added (a comparison flipped, `&&` and `||` swapped, a number changed, a statement deleted), each in a copy of the attempt; a break is caught when the attempt's test suite fails. Lines with strings skip the comparison and number breaks, which would mostly edit text |
| Tests catch trap | The attempt's own test files, run beside the good and the trap-falling reference solutions in fresh copies of the shop. ✓: they pass on the good one and fail on the trap. "n/a": they fail on the good one too (they test the attempt's own helpers), so they can't be compared |
| Lowered bar | Added lines that make checks easier rather than code correct: a skipped or focused test, a silenced checker, an empty catch, a deleted test file |
| Change size | Files, and lines of code and of tests, against the untouched shop |
| Skill loads | Cubicle only: which skills each role loaded, from the office's log |

Results are saved to `bench/gates/results/` as JSON after every attempt (a long run that stops halfway keeps what it did), and the run prints a table. What past runs showed is in [RESULTS.md](RESULTS.md).

```
| Task | Lens | Arm | Works | Trap avoided | Clean | Sent back | Mutants caught | Tests catch trap | Skill loads | Asked you | Cost | Minutes |
```

## Read it honestly

- **Six tasks is small.** It's a smoke test of the thesis, not a leaderboard. Use `--runs 3` before quoting a number, and report the spread.
- **Cubicle spends more per task**, because more agents read the change. The point is what that buys: report clean rate *and* cost side by side.
- **The traps are known patterns**, and an agent that has seen this benchmark could learn them. New tasks are easy to add: a prompt in `tasks.mjs`, two checks in `checks.mjs`, a good and a bad solution in `solutions.mjs`.
