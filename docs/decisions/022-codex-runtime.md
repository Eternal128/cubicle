# 022: OpenAI Codex CLI as a second runtime (experimental)

**Status:** Proposed. Experimental. Adds to [004](004-headless-claude-code.md) and [020](020-sandboxed-commands.md); changes neither for Claude Code agents.

## Context
Every Cubicle agent is a Claude Code process. People ask what happens if Anthropic builds this. The answer is the runtime port ([003](003-ports-and-adapters.md)): Cubicle's value is the team, the checks and the office, not one CLI. A second real adapter shows the port holds.

OpenAI's Codex CLI has what we need: a non-interactive mode with JSON events (`codex exec --json`), resumable sessions, MCP servers, and its own sandbox.

Codex wasn't installed on the machine this was built on. So every flag, config key and event shape below was read from the source at the latest stable tag, [rust-v0.173.0](https://github.com/openai/codex/tree/rust-v0.173.0), and from the official docs. Nothing has run against the real CLI yet.

## Decision

### Choosing it
`"runtime": "codex"` in `.cubicle/config.json` (zod-checked; the default is `"claude"`). One setting for the whole team. It's not in the Settings window: it's a file-only switch while it's experimental, and saving Settings keeps it. Only `app.ts` reads it to pick the adapter. `cubicle doctor` then checks for `codex` on PATH and signed in (`codex login status`, or `CODEX_API_KEY` set) instead of Claude Code.

### One turn
Each turn is one process:

```
codex exec --json --cd <desk> --sandbox <mode> [--add-dir <git folder>…]
  --ignore-user-config --ignore-rules
  -c approval_policy="never" -c sandbox_workspace_write.network_access=false
  -c web_search="disabled" -c shell_environment_policy.ignore_default_excludes=false
  -c developer_instructions="<role brief>"
  -c mcp_servers.cubicle.url="http://127.0.0.1:<port>/mcp/<agent>"
  -c mcp_servers.cubicle.bearer_token_env_var="CUBICLE_MCP_TOKEN"
  -c mcp_servers.cubicle.required=true
  -c mcp_servers.cubicle.default_tools_approval_mode="approve"
  [--model <model>] [resume <session id>] -
```

- **Prompt on stdin.** The final `-` makes Codex read the whole prompt from stdin.
- **Memory.** The first turn's `thread.started` gives the session id. Later turns add `resume <id>`. The docs say to put `--cd` and `--sandbox` *before* `resume` for them to apply to the resumed session, so we do.
- **The brief** goes in `developer_instructions`, Codex's "extra developer instructions" (Claude Code gets it as `--append-system-prompt`).
- **Cubicle's tools.** Cubicle's MCP server, by URL, with the agent's secret read from an environment variable (`bearer_token_env_var`), never on the command line. `required` fails the turn if the server isn't there. `codex exec` cancels any tool call that asks for approval, so Cubicle's server is set to `approve`: Cubicle checks every call itself. Extra MCP servers from the config come along by role, as for Claude Code; their header and env values also travel as environment variables (`env_http_headers`, `env_vars`).
- **Models.** `--model` only when a Codex model is set. Claude names (`sonnet`, `claude-…`) mean "Codex's default", so a config made for Claude doesn't break.

### Events
`codex exec --json` prints one JSON object per line. Each line is checked with zod; unknown lines are skipped.

| Codex | Cubicle |
| --- | --- |
| `thread.started` (`thread_id`) | `session` |
| `turn.started`, a `reasoning` item | `thinking` |
| `agent_message` item | `text` (the last one is the turn's summary) |
| `command_execution` item | `tool` "Bash" ("Running npm test", the `bash -lc` wrapper removed); `failed` or `declined` adds a `tool_error` |
| `file_change` item | `tool` "Edit" ("Editing src/app.ts and 2 more"); `failed` adds a `tool_error` |
| `mcp_tool_call` item | `tool` `mcp__<server>__<tool>`, described like Claude Code's; a failure adds a `tool_error` |
| `todo_list`, `web_search`, `collab_tool_call` items | `tool` (planning, docs, delegating) |
| `error` item, `error` event | a logged `tool_error` only: Codex reports errors it retries too |
| `turn.completed` (`usage`) | `done`: tokens, cost unknown |
| `turn.failed` (`error.message`) | `error`, then `done` |

A tool shows once, whether Codex sends `item.started`, `item.completed` or both. If Codex exits without `turn.completed`, the turn fails with the last error it reported, or the last line of its stderr.

### Cost: tokens, not dollars
Codex reports tokens only: `input_tokens`, `cached_input_tokens`, `output_tokens`, `reasoning_output_tokens`. Neither the docs nor the event types carry a price. So:

- `done.costUsd` is `null` for Codex. The core marks the agent's cost **unknown** and adds nothing. The UI shows "Unknown" (or "$0.50 + unknown" for a mix), never $0.00.
- Tokens are counted per agent and shown in its panel. The source shows `turn.completed`'s usage is the thread's running total (`usage_from_last_total`), and that a resumed thread gets its saved total back. So tokens are counted like Claude Code's cost: each turn adds what's new since the session's last total. If a total ever goes down, it's taken as a fresh count.
- **Budgets can't stop a Codex agent.** The $ caps need dollars. `cubicle doctor` says so as a warning. This breaks the "every agent has a budget" rule for Codex, which is the main reason it stays experimental. A token cap is the obvious next step.

### Safety
| Cubicle's rule | Claude Code (020) | Codex |
| --- | --- | --- |
| Builders write only in their desk | acceptEdits in the desk, sandbox for commands | `--sandbox workspace-write`, `--cd <desk>`. Codex keeps `.git` read-only, including the git folder a worktree points to, so commits would fail. We add only what a commit needs: the desk's own `.git/worktrees/<desk>`, `.git/objects`, and `.git/refs/heads/feat` with its log. Never hooks, config or `main`'s ref. |
| The lead reads only | read-only tools, no Bash | `--sandbox read-only`. Same for the reviewer and auditors. They can run read-only commands, which Claude Code leads can't. |
| No network unless allowed | the sandbox's allowed websites | **No network for anyone**, even with Cubicle's sandbox off. Codex has no per-command deny list we can set from outside, so with a network a worker could `git push` or `gh pr merge`. Allowed websites aren't mapped yet (Codex's per-domain rules need permission profiles and a proxy feature we couldn't test). |
| Never "full auto with no sandbox" | fail closed | Never `danger-full-access`, `--dangerously-bypass-approvals-and-sandbox` or `--trust`. `approval_policy="never"`: nothing is escalated out of the sandbox, it's refused. |
| Agents can't loosen their own limits | `--setting-sources`, denied config files | `--ignore-user-config` and `--ignore-rules`: your `~/.codex/config.toml` and rules don't apply. A repo's `.codex/` isn't loaded (untrusted projects skip it) and stays read-only in the sandbox. |
| Shell secrets stay yours | agentEnv | Same filter, minus Claude's variables, plus `CODEX_API_KEY`. `ignore_default_excludes=false` keeps variables named like keys, secrets and tokens (the MCP secret included) out of the agent's commands. Extra MCP servers' header values travel in variables ending in `_TOKEN` for that reason, and the variables in a server's `env` are listed in `shell_environment_policy.exclude`. |
| No AI attribution | Claude Code settings | Codex can tell the model to add `Co-authored-by: Codex` when your ChatGPT account has commit attribution on. Cubicle's existing check refuses such commits at `open_pull_request`, so it's caught, but the agent then has to fix it. Turn attribution off in your Codex account, or use an API key. |

### What the adapter doesn't do (both are optional in the port)
- **Turns don't outlive Cubicle** (no detach/reattach, [011](011-turns-outlive-cubicle.md)). A Codex turn is a child of Cubicle, so `keepAgentsRunning` is off for Codex.
- **No messages mid-turn** (no deliver, [010](010-live-messages.md)). `codex exec` takes one prompt, so messages wait for the agent's next turn.
- `workerAllowedTools` don't apply: Codex limits commands with its sandbox, not an allow-list.

## What's verified, and how
From the source at [rust-v0.173.0](https://github.com/openai/codex/tree/rust-v0.173.0) and the docs:

- `exec` flags `--json`, `--ignore-user-config`, `--ignore-rules`, `-o`, `resume <id>`, prompt from stdin with `-`: [exec/src/cli.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/exec/src/cli.rs). `--cd`, `--sandbox` (`read-only`, `workspace-write`, `danger-full-access`), `--add-dir`, `--model`: [utils/cli/src/shared_options.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/utils/cli/src/shared_options.rs). `-c key=value` parsed as TOML: [utils/cli/src/config_override.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/utils/cli/src/config_override.rs).
- `--full-auto` is gone, flags go before `resume`, `CODEX_API_KEY`, the example JSON stream: [non-interactive mode docs](https://developers.openai.com/codex/noninteractive) (now served at learn.chatgpt.com/docs/non-interactive-mode).
- Event and item shapes: [exec/src/exec_events.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/exec/src/exec_events.rs). Usage is the thread total: [exec/src/event_processor_with_jsonl_output.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/exec/src/event_processor_with_jsonl_output.rs). Restored on resume: [app-server/src/request_processors/token_usage_replay.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/app-server/src/request_processors/token_usage_replay.rs).
- `exec` defaults to `approval_policy` never and cancels MCP approval requests: [exec/src/lib.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/exec/src/lib.rs). `approve` is the most permissive tool approval mode: [config/src/mcp_types.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/config/src/mcp_types.rs).
- MCP keys (`url`, `bearer_token_env_var`, `env_http_headers`, `env_vars`, `required`, `default_tools_approval_mode`), `developer_instructions`, `web_search`, `sandbox_workspace_write.network_access`, `shell_environment_policy.ignore_default_excludes`, project trust: [config reference](https://developers.openai.com/codex/config-reference).
- Network off by default in `workspace-write`; `.git`, `.codex`, `.agents` read-only, including a worktree's git folder: [approvals and security docs](https://learn.chatgpt.com/docs/agent-approvals-security), and [protocol/src/permissions.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/protocol/src/permissions.rs).
- `codex login status` exits 0 only when signed in: [cli/src/login.rs](https://github.com/openai/codex/blob/rust-v0.173.0/codex-rs/cli/src/login.rs).
- Commit attribution comes from the account's setting: [ext/git-attribution](https://github.com/openai/codex/tree/rust-v0.173.0/codex-rs/ext/git-attribution/src).

Tested (deterministic, no network): a fake `codex` (`test/fixtures/fake-codex.mjs`) that prints this JSONL; unit tests for the parser, the argv per role, the MCP overrides and the environment; an integration test that runs the adapter against the fake in a real temp repo and worktree (argv, desk as working folder, MCP secret only in the environment, sandbox flags, resume, mapped events, failure, abort, missing binary); and the whole app with `"runtime": "codex"`.

## Not verified (not run against the real CLI)
- That the real `codex exec` accepts this exact argv, in this order, at your installed version. Older versions lack `--ignore-user-config` and `--ignore-rules`.
- That a worker can `git commit` inside the sandbox with the extra folders. Read from `permissions.rs` (an explicit writable folder wins over the default `.git` protection), never run, on macOS or Linux.
- That `developer_instructions` applies again on a resumed session.
- That MCP calls to Cubicle go through with `approve`, and that `required` fails fast when Cubicle is down.
- That `shell_environment_policy.exclude` hides an extra server's variables from commands while the server still gets them.
- That a resumed thread's usage really comes back as a running total (read from the source).
- Linux and Windows: Codex's sandbox needs on those systems weren't checked.

## Consequences
The port now has two real adapters, and the core only learned one new idea: a cost can be unknown. A Codex team is safer than a Claude Code team in one way (no network at all) and weaker in two (no dollar budgets, no deny-read of key folders like `~/.ssh`; with no network there's no way out for what's read, except through Cubicle's own tools, and Cubicle scans pushes for secrets). Until someone runs it against the real CLI and checks the list above, it stays experimental and off by default.
