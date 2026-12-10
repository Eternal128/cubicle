# 021: You settle what a check and a builder can't

**Status:** Proposed. Adds to 018 (code reviewer) and 019 (auditors).

## Context
A check that asks for changes sends the task back to its builder, and the builder's fix goes through the checks again. Nothing limited how many times. The gate benchmark (`bench/gates`) ran a team with Haiku checkers, and two of five tasks hit the 30-minute timeout instead of finishing:

- **They went round.** A reviewer asked three times for an untrimmed heading to be trimmed a particular way. That took 10 builder turns and 8 lead turns, and never ended.
- **It wasn't the task's problem.** A security auditor flagged, as critical, that invoices were served without signing in. That was true of a shop with no sign-in at all, and was outside what the task asked. The builder couldn't fix it in that PR, and the auditor wouldn't approve without it.

Both are judgement calls that the person who owns the repo should make, in one click, and not two models arguing on your money.

## Decision
1. **Two rounds, then you.** A check sends a task back at most twice (`MAX_SEND_BACKS`). A third request for changes from the same check becomes a question for you. Every later one does too, until it approves.
2. **Outside the task is yours.** A finding can carry `outsideTask: true`: the problem was already there, or the task never asked about it. Those don't go back to the builder. If they're all that blocks the task, you get the question at once. If the task has its own problems too, those go back as usual, and the builder is told to leave the others alone.
3. **One card, three answers.** **Ship as is** passes the check, and the PR comes to you. **Send it back** gives the builder another round (and makes the outside-the-task findings theirs to fix). **Make it a follow-up** passes the check, and the lead writes a new task for what's left. That's recommended when the problems are outside the task. Typing your own answer sends it back with your words.
4. **The task waits for you.** It stays in its checks, with the check marked failed and "Waiting for you" on the board. Nothing hands it back meanwhile. The card can't be dismissed. If you merge, close or mark the task done first, the card closes.

## Consequences
A disagreement costs at most three review rounds before a person sees it, and a problem the task didn't cause no longer blocks it. Checkers are told the limit, and asked to report everything that blocks in one review rather than a little more each round.

Limits:
- QA isn't covered. A failing test is evidence, not an opinion, and QA's failures still go back every time.
- A problem the spec hands to another task ("don't edit src/orders.js; a parallel task is making it faster") isn't a finding at all: the checker says in its summary that it left it to that task, whose own checks cover it. Otherwise the human is asked about work that is already planned, and the lead writes a task that duplicates it.
- The checker decides what's outside the task. A checker that marks a real problem of the change as outside it hands you the call, and doesn't let it through: the card still shows it to you.
