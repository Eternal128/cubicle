# 014: The debrief

**Status:** Proposed (bet)

## Context
Cubicle's promise is that the team works while you're away: agents keep going when you close the tab, and even when Cubicle closes ([ADR 011](011-turns-outlive-cubicle.md)). But coming back meant reading the chat, the board and the activity feed and working out the difference yourself. "What did they do, what does it need from me, what did it cost?" had no single answer.

## Decision
A **debrief card** answers it on one screen: what merged, what's ready for you to merge, the questions waiting, what each agent did (turns, spend, the summary of their latest turn), any agent that hit an error, and the lead's latest note to you.

- **Worked out in the browser, from state Cubicle already has.** `web/data/debrief.ts` is a pure function of the team state, a *visit* and the time. A visit is when you last looked plus each agent's spend and turn count then (spend and turns only ever grow, so the difference is what happened since). No new server state, no new events, no new API.
- **The browser remembers your last visit**, per repo, in `localStorage`: every 30 seconds while the office is visible, and when you hide or leave it.
- **It opens by itself** when you come back (a new tab, or a tab that was hidden) after at least 10 minutes and something happened. Otherwise it stays shut. Short trips and quiet nights don't interrupt you.
- **Any time, on demand**: the clock button in the top bar, or <kbd>w</kbd>. On demand it counts from when you last closed it ("Since you last caught up"); closing it means you're caught up.
- **Light on the office.** Only the note of your last visit (`web/data/visit.ts`) loads with the office. The summary is fetched after an absence of 10 minutes or more, or when you ask, and the card loads with it.
- **The hosted demo** remembers nothing (it starts fresh on every load), so the debrief counts from when you opened the page.

## Alternatives
- **A server-side "since" endpoint.** More exact (it could keep a history of status changes), but it's a new API and a new store for a question the client can answer from what it already holds. If a debrief needs history the state doesn't keep (the log is capped at 500 lines), revisit this.
- **A digest message from the lead.** Cheap to add, but it costs a model turn, and the numbers would come from an agent's word rather than from facts, against the spirit of [ADR 012](012-checked-handoffs.md).

## Consequences
Coming back is one card. The numbers are facts from state, so they agree with the board and the top bar. Limits: a visit saved before this change has no list of ready and done tasks, so "merged since" falls back to each task's last update time, and a merged task edited later counts as new; and a debrief can't show what fell off the capped log (500 lines). An agent whose runtime reports no price (Codex) shows its spend as unknown, not $0. One browser's visit isn't shared with another browser.
