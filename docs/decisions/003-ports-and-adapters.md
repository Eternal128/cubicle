# 003: Ports and adapters for the runtime and the workspace

**Status:** Accepted

## Context
We want a zero-cost demo, a hosted demo and fast, deterministic tests, without a second copy of the logic.

## Decision
The core talks to two small interfaces: `AgentRuntime` (run one turn, stream events) and `Workspace` (desks, commits, pull requests). Adapters: Claude Code and a scripted team; git and gh, and an in-memory workspace. Only `app.ts` chooses adapters.

## Consequences
`cubicle --demo` and the system tests run the real orchestrator, tool host and state machine. Adding Codex, or a Docker sandbox, means writing one new adapter.
