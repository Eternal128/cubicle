# 025: Claude Code through the Agent SDK, paid from an API key

**Status:** Accepted. Adds to [004](004-headless-claude-code.md) and [022](022-codex-runtime.md); changes neither.

## Context
Every Cubicle agent runs the `claude` CLI, signed in the way you signed it in. Anthropic's API credits pay for the Claude API and the Claude Agent SDK, but not for Claude Code sessions. We checked this: with `ANTHROPIC_API_KEY` set to a key whose account holds credits, the CLI's first request fails with "Credit balance is too low", while the same key works for a plain API request and for an Agent SDK `query()`.

So someone with API credits, or a team that buys Claude by the token, can't spend them on Cubicle today.

## Decision
A third runtime, `"runtime": "agent-sdk"` in `.cubicle/config.json` (zod-checked). It runs each turn with `query()` from [`@anthropic-ai/claude-agent-sdk`](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk), which is Claude Code packaged as a library.

- **Same rules as the CLI.** The role's tools, denied tools, permission mode, whose settings files apply, the model and the effort come from `turnRules()`, which `claudeArgs()` now uses too. The sandbox settings come from the same `agentSettingsObject()`, and Cubicle's MCP server from the same `mcpConfig()`, with the agent's secret in a header. Skills load as a local plugin.
- **Same events.** The SDK yields the messages the CLI prints as stream-json, so the same `StreamParser` reads them.
- **Same environment rules.** `agentEnv()` holds back your shell's secrets; `ANTHROPIC_*` stays, because that's how the SDK gets the key.
- **The key pays, even inside Claude Code.** If Cubicle is started from a Claude Code session (or the desktop app), that session's gateway and sign-in variables (`ANTHROPIC_BASE_URL`, `CLAUDECODE`, `CLAUDE_CODE_ORGANIZATION_UUID` and the like) are dropped, or the agents would bill the parent's plan instead of the API key. A gateway you set in Settings → Environment still applies, and those settings go on top of the shell's variables, as with the CLI.
- **Doctor** checks for `ANTHROPIC_API_KEY` instead of the `claude` CLI. The SDK brings its own Claude Code.

### What it doesn't do (both are optional in the port)
- **Keep running when Cubicle closes.** A turn runs inside Cubicle's process, like Codex's. `keepAgentsRunning` now applies only to the CLI runtime.
- **Take messages mid-turn.** `deliver` isn't implemented, so a message sent during a turn starts the next one. The SDK can stream input; that's a follow-up.

## Consequences
- One new dependency, `@anthropic-ai/claude-agent-sdk`, pinned (since changed: see the update below). It's Anthropic's own and brings the Claude Code binary for each platform as an optional dependency.
- The CLI stays the default: it uses your Claude plan, and its turns survive restarts.
- Verified: unit tests with a fake `query()` (options, events, failures, stopping), and a real run of Cubicle on its own repo with a key whose account held credits.

## Update: the SDK is an optional install
The SDK's own Claude Code is about 400 MB, and npm downloaded it for everyone: 386 MB of the 459 MB that installing Cubicle took on an Apple silicon Mac. Only this runtime uses it. So it's now an optional peer dependency, pinned to the same version, and imported only when a turn runs.

- Whoever picks `"agent-sdk"` installs the SDK once, next to Cubicle. Doctor checks it's there and is the pinned version, and gives the command. A turn without it fails with the same command.
- Doctor wants exactly the pinned version, because the rules that keep file tools in the desk are enforced by the Claude Code inside the SDK.
- The cost: one more step for people on an API key, and again when Cubicle moves to a newer SDK.
