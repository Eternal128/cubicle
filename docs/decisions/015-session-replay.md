# 015: Session replay

**Status:** Proposed (bet)

## Context
Cubicle already records every state change: the store appends each event, with its time, to `.cubicle/events.jsonl`. Nothing read it back. Once a session was over, the only way to see what happened was the chat and the board as they ended up, not how the team got there.

## Decision
**Replay** plays a session back in the same office: people walk, type and talk as they did, the board fills, and the chat grows. It's read-only.

- **The server serves the history it already writes.** `GET /api/history` returns the newest events from `events.jsonl`, at most 5 MB, after flushing anything not yet written. If the current log is shorter than that because it was just rotated, it reads on back into the newest rotated logs. Lines that aren't events are skipped. Runs that don't write the file (the demo, and the hosted demo in the browser) keep the same events in memory (`core/history.ts`, capped at 20,000), so replay works there too.
- **The browser rebuilds each moment with the reducer the live UI already uses** (`applyEvent`). `web/data/replay.ts` is pure:
  - It starts from an empty office with the same people.
  - It lays the events on a timeline where any quiet stretch longer than **5 seconds plays as 5 seconds**, so a night's work plays in minutes.
  - A cursor folds in only the new events when you move forward, and starts again only when you seek back.
- **The office takes a replay clock**, so speech bubbles follow the replayed moment instead of the real time.
- **The player:** the replay button in the top bar or <kbd>r</kbd>; play or pause with <kbd>Space</kbd>; 1×, 4×, 16× or 64×; a scrubber; **Back to live**. It's a strip under the top bar, like the demo note, so nothing covers the office. While replaying, the side panel shows the team as it was but read-only: no questions, no composer, no board actions, and agents' desks don't open, because those act on the live team. The top bar stays live, and the player says how much is waiting for you now.
- **It loads only when you start a replay.** The player, its timeline and its CSS are one chunk (`panels/ReplayPlayer.tsx`) that hands the app each frame. The office bundle carries only the button and the switch between live and replayed state.

## Alternatives
- **Video-style recording** (screenshots or canvas capture). Heavier, doesn't scrub cleanly, and loses the data. Events are smaller and can be re-rendered in any theme or size.
- **A server-side replay engine.** The reducer already runs in the browser and is tested; doing it on the server would duplicate it.

## Consequences
You can see how a session unfolded, share it on a screen, and debug "why did Ada do that?" by scrubbing to the moment. Limits:
- History beyond the newest 5 MB (or 20,000 events in memory) isn't replayed.
- Replay starts from an empty office, so a history cut by those limits starts mid-story: tasks that existed before appear when they next change.
- Walking is animated live by the office, so fast scrubbing jumps rather than walks.
- Rotated logs past the newest few are deleted, so a long-lived repo's oldest history is gone for replay too.
