# 004: Headless Claude Code with resumed sessions

**Status:** Accepted

## Context
Agents need a capable coding loop with file tools, a shell and a permission system. Writing our own would be a large project, and a worse one.

## Decision
Each turn runs `claude -p --output-format stream-json`, with the role brief appended to the system prompt, a strict MCP config pointing at Cubicle only, a per-role tool allow-list, a per-turn budget, and `--resume <session>` so the agent remembers earlier turns. The prompt goes in on stdin.

## Consequences
We reuse Claude Code's tools, safety model and context management. We depend on its stream-json format, so the parser ignores unknown lines and is tested against recorded transcripts.
