# 005: Event-driven turns, not polling loops

**Status:** Accepted

## Context
Agents could loop forever ("anything for me?"), or sleep until there is something to do.

## Decision
Each agent has an inbox. A message, an assignment or an answer to a question lands there and, if the agent isn't busy, starts one turn with the whole inbox as the prompt. One turn at a time per agent; agents run in parallel.

## Consequences
Idle agents cost nothing. Every turn has a visible cause in the log ("Turn 3: from Ada"). Mail that arrives mid-turn is batched into the next turn.
