# 011: Turns outlive Cubicle

**Status:** Accepted

## Context
An agent's turn ran as a child of Cubicle's process. Closing Cubicle, or its terminal, killed every turn in progress, so a half-finished task had to start its turn over. JSM HQ keeps agents running in tmux sessions.

## Decision
Each turn runs in a small detached **runner** (`runtime/runner.ts`), started in its own session so Ctrl+C or a closed terminal can't reach it. The runner owns Claude Code and talks to Cubicle only through files in `.cubicle/runs/<run>/`:

| File | Written by | What |
| --- | --- | --- |
| `spec.json` | Cubicle | What to run (private; deleted when the turn is read to the end) |
| `out.jsonl` | runner | Claude Code's stream-json output |
| `in.jsonl` | Cubicle | Messages for the agent mid-turn ([ADR 010](010-live-messages.md)) |
| `closed`, `exit.json` | runner | Input closed; how it ended, and any message that arrived too late |
| `stop` | Cubicle | The turn was stopped. For a runner too new to have a pid to signal; it checks before it starts Claude Code |
| `cursor`, `consumed` | Cubicle | How far it has read; read to the end |

Cubicle follows `out.jsonl`. On close it stops reading without stopping the runner. On start it finds runs not read to the end, and follows each from its cursor. The line it was handling when it closed is read again rather than lost. Pause, restart and Stop team kill the runner's process group, and mark the run as read. Claude Code gets 3 seconds to end before the runner kills it. Before following or signalling a pid an earlier run left behind, Cubicle checks that the process is really that run's runner (its command line names the run folder): after a reboot the number can belong to another program.

No tmux: the runner is plain Node, so it works anywhere Cubicle does, and the structured events the office runs on survive.

Agents' MCP secrets are saved in `.cubicle/secrets.json` (mode 0600) so a turn that outlives a restart still authenticates. At start, every agent that isn't in such a turn gets a new one.

## Consequences
Closing Cubicle no longer throws away work in progress. While Cubicle is closed, agents can still code, test and commit, but its tools don't answer. Claude Code doesn't reconnect to an MCP server within a turn, so the agent finishes what it can and ends the turn; on restart Cubicle reminds it to open its PR. Checked live with real Claude Code: Ada committed `divide(a, b)` while Cubicle was closed, and opened the PR after the restart.

Costs: a process and a folder per turn, file polling (100 ms), and one more secret on disk.
