# 010: Messages reach agents in the middle of a turn

**Status:** Accepted

## Context
Each agent turn is one run of headless Claude Code. Messages that arrived mid-turn waited in the inbox until the turn ended, so "stop, use purple instead" landed only after the agent had finished the wrong thing.

JSM HQ answers this with a real terminal per agent: you type into the agent's PTY. Cubicle's office runs on Claude Code's structured events (who's typing, what file, the cost); a raw terminal would lose them.

## Decision
Keep the structured stream, and keep its input open: run Claude Code with `--input-format stream-json --replay-user-messages`, send the turn's prompt as the first input message, and write any message that arrives mid-turn as another one. Claude Code picks it up after its current step and echoes it back; Cubicle turns the echo into "seen" for that message.

- A turn ends when a result arrives and every message sent into it has been echoed. A result with messages still unseen is held back: Claude Code goes on to handle them, and only the last result ends the turn.
- Once the input is closed, new messages go to the inbox as before, and start the next turn.
- The scripted demo team does the same at its next step, so the hosted demo shows it too.

Checked live with real Claude Code: a message sent during a 5-second command was seen right after it, and handled in the same reply.

## Consequences
Messages from you, teammates and Cubicle reach an agent within one step instead of one turn, and the UI can show Sent, Waiting and Seen honestly. The cost is a little runtime bookkeeping (which messages are unseen) and depending on two Claude Code flags.
