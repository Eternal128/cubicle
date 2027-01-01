<div align="center">

<img src="src/web/public/favicon.svg" width="72" alt="" />

# Cubicle

**An AI dev team that checks its own work, before you ever see it.**

You approve the plan. Builders write the code, each on their own branch.<br/>
Testers, auditors and a code reviewer check every change and send it back until it's right. You merge what's worth merging.

[![npm](https://img.shields.io/npm/v/cubicle-ai?color=4b4bd8)](https://www.npmjs.com/package/cubicle-ai)
[![CI](https://github.com/Eternal128/cubicle/actions/workflows/ci.yml/badge.svg)](https://github.com/Eternal128/cubicle/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A522.12-3c873a)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**[Install](#install)** · **[Try it in your browser](https://cubicle-rho.vercel.app)** · **[How it works](#how-it-works)** · **[FAQ](#faq)**

<br/>

[![Cubicle in 25 seconds: you ask once, the lead plans, builders build, QA and a code reviewer check the work, and it's ready for your merge. Click to play the video.](docs/media/cubicle-promo.gif)](docs/media/cubicle-promo.mp4)

<sub>A real run, not the demo: the team built a tip splitter in a new repo, with 2 tasks and 50 passing tests, in about 6 minutes, for $1.87.<br/>
[Watch it in HD](docs/media/cubicle-promo.mp4) · [Watch the whole run, unedited, at 8× speed](docs/media/cubicle-real-run-8x.mp4)</sub>

</div>

## Install

One command, in the repo you want the team to work on:

```bash
npx cubicle-ai
```

That's it if you already use Claude Code. The office opens in your browser, and you tell the lead what you want. Put the first request right on the line to start the team straight away:

```bash
npx cubicle-ai "Add a CONTRIBUTING.md with setup, test and PR steps"
```

> **Just looking?** [Try Cubicle in your browser](https://cubicle-rho.vercel.app). A simulated team builds features for a sample shop. No install, no account, no cost.

### What you need

| | Version | Check | Get it |
| --- | --- | --- | --- |
| [Node.js](https://nodejs.org) | 22.12 or newer | `node --version` | [nodejs.org](https://nodejs.org), or `brew install node` on macOS |
| Git | any recent | `git --version` | Comes with macOS (Xcode tools) and most Linux; else [git-scm.com](https://git-scm.com) |
| [Claude Code](https://claude.com/claude-code) | 2.1.334 or newer | `claude --version` | `npm install -g @anthropic-ai/claude-code`, then run `claude` once to sign in |
| [GitHub CLI](https://cli.github.com) | optional | `gh auth status` | `brew install gh` or [cli.github.com](https://cli.github.com), then `gh auth login` |

Claude Code is the team's brain: every agent is a Claude Code session, on your Claude plan or API key. The GitHub CLI is optional: with it, finished work arrives as pull requests; without it, it waits on local branches for you.

### Step by step

**1. Install Cubicle.** Install it once, so the `cubicle` command is always there and starts fast:

```bash
npm install -g cubicle-ai
```

Or skip this step and type `npx cubicle-ai` wherever this guide says `cubicle`. `npx` always runs the latest release.

**2. Sign in to Claude Code,** if you haven't yet. Run `claude` once and follow the prompts. Cubicle uses the same sign-in; it never asks for a key of its own.

**3. Check your machine.** In the repo you want to work on:

```bash
cd your-project
cubicle doctor
```

```text
  Cubicle 1.1.0: checking /Users/you/your-project

  ✓ Node.js        v22.17.1
  ✓ Git            git version 2.39.5
  ✓ Repository     /Users/you/your-project
  ✓ Base branch    main
  ✓ Claude Code    2.1.334 (Claude Code)
  ✓ Sandbox        macOS's built-in sandbox
  ! GitHub remote  no origin remote
      → Optional. Without it, finished work waits on local branches for you to review.

  Ready, with optional extras missing (see !).
```

Every ✗ comes with the exact command or link that fixes it. Run it again until it says **Ready**.

**4. Start the office.**

```bash
cubicle "Add a dark mode toggle"
```

Your browser opens the office at `http://127.0.0.1:4747`. The lead reads your repo, writes a plan, and shows it to you in **Needs you**. Click **Start** (or press <kbd>1</kbd>) and the builders get to work, each on their own branch. Nothing touches your code before you start, and nothing is ever merged without you.

### By platform

<details>
<summary><b>macOS</b></summary>

<br/>

```bash
brew install node gh
npm install -g @anthropic-ai/claude-code cubicle-ai
claude          # sign in once, then exit
gh auth login   # optional: pull requests
```

The sandbox that contains agents' commands is built into macOS. Nothing else to install.

</details>

<details>
<summary><b>Linux</b></summary>

<br/>

Install Node.js 22.12+ from [nodejs.org](https://nodejs.org) or your package manager (on Ubuntu and Debian, [NodeSource](https://github.com/nodesource/distributions) has current versions). Then:

```bash
sudo apt-get install -y git bubblewrap socat
npm install -g @anthropic-ai/claude-code cubicle-ai
claude          # sign in once, then exit
```

`bubblewrap` and `socat` run Claude Code's sandbox, which keeps every agent's commands inside its own folder. `cubicle doctor` tells you if they're missing. If `npm install -g` fails with a permissions error, [set an npm prefix in your home folder](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally) instead of using `sudo`.

</details>

<details>
<summary><b>Windows</b></summary>

<br/>

Use [WSL2](https://learn.microsoft.com/windows/wsl/install) with Ubuntu, then follow the Linux steps inside it. Claude Code's sandbox doesn't run on Windows itself. Cubicle hasn't been tested on Windows yet: reports are welcome.

</details>

### Update or remove

```bash
npm install -g cubicle-ai@latest   # update
npm uninstall -g cubicle-ai        # remove
```

With `npx`, use `npx cubicle-ai@latest` to be sure you get the newest release. Cubicle keeps its state in `.cubicle/` in each repo, hidden from `git status`. Delete that folder to start a repo fresh.

### More ways to run it

- **From your own Claude Code:** `claude mcp add cubicle -- cubicle mcp` (or `-- npx -y cubicle-ai mcp`), then ask Claude to "have the team add dark mode". See [Hand work to the team from Claude Code](#hand-work-to-the-team-from-claude-code).
- **On an Anthropic API key** instead of a Claude plan: see [Running on an API key](#running-on-an-api-key).
- **On OpenAI's Codex CLI** (experimental): see [Using Codex](#using-codex-instead-of-claude-code-experimental).

## Why Cubicle

Coding agents are fast, but one agent in one terminal is one task at a time, and you can't see what it's doing. Cubicle runs a whole team, safely, where you can see it.

- **Real parallel work, no collisions.** Every builder gets their own [git worktree](https://git-scm.com/docs/git-worktree) and `feat/` branch. Your own checkout is never touched.
- **Checked, not just "done".** Each task starts with a spec Cubicle checks. A QA tester writes tests for it, and Cubicle runs your test suite itself. A reviewer reads every change, and security, accessibility and performance auditors read the risky ones.
- **You stay in charge.** Agents can't push to `main` or merge, and there's no merge tool. When they need a decision, they stop and ask you.
- **Costs you can see and cap.** Each role gets the model and effort its work needs: Opus where one decision steers a lot of work, Sonnet for the bulk. There's a spending cap per turn and per agent, and the top bar shows what's been spent. Idle agents cost nothing.
- **You can see everything.** Click anyone to see what they're doing, every command they ran, and what each turn cost.

## How it works

```mermaid
flowchart LR
    You(["You"]) -->|"Add a dark mode"| Lead["Lead<br/>plans tasks"]
    Lead -->|"task + spec"| B1["Builder<br/>own branch"]
    Lead -->|"task + spec"| B2["Builder<br/>own branch"]
    B1 --> Checks["QA → auditors → review"]
    B2 --> Checks
    Checks -->|"changes needed"| B1
    Checks -->|"pull request"| You
```

1. **You ask.** Tell the lead what you want in the chat.
2. **The lead plans.** It splits your request into small tasks, each with a spec: goal, acceptance criteria, edge cases and a risk level.
3. **Builders build.** Each builder works in their own copy of the repo on a `feat/` branch, commits, and opens a pull request with evidence for every acceptance criterion.
4. **The work gets checked.** QA writes tests, auditors read the risky changes, and the reviewer approves it or sends it back. If a check and the builder can't settle it in two rounds, or a check finds a problem outside the task, you decide with one click. Review comments you leave on GitHub go back to the builder who wrote the code.
   When a task passes its checks, its PR gets one comment from Cubicle, kept up to date: the plan and its risk, what each check ran and found (skipped checks too), and what the task cost.
5. **You merge.** When a PR is ready, it waits at your desk. Cubicle notices the merge, closes the task and clears the desk.

The agents are [Claude Code](https://claude.com/claude-code), run headless. They change things only through Cubicle's [MCP](https://modelcontextprotocol.io) tools, each role with its own set. The office in your browser is drawn live from those events.

For the full picture (request flow, every tool, design decisions and code layout), see **[docs/architecture.md](docs/architecture.md)**.

## Meet the team

| Who | Role | What they do |
| --- | --- | --- |
| **Dr. Deadline** | Lead | Plans requests into tasks and hands them to the right builder |
| **Ada, Linus, Grace…** | Builders, 1 to 8 | Write the code. Each has a specialty: frontend, backend, testing, DevOps or docs |
| **Margaret** | QA tester | Writes tests against each spec. Cubicle runs your test command itself |
| **Edsger** | Code reviewer | Reads every change against its spec, and approves it or asks for changes |
| **Radia** | Security auditor | Reads high-risk changes: sign-in, payments, data, secrets |
| **Vint** | Accessibility auditor | Checks UI changes against WCAG |
| **Donald** | Performance auditor | Reads changes that could make things slower |

A new team has the lead, two builders and every checker: QA, the code reviewer, and the security, accessibility and performance auditors. Each task goes only to the checkers it needs, so an auditor with nothing to read costs nothing. Turn checkers off, rename people, add builders and pick models in **Settings** (press <kbd>,</kbd>).

## See it

![The Cubicle office: the lead hands out tasks, builders type at their desks, and a builder stops to ask a question](docs/screenshots/office-demo.gif)

### A real run

The video at the top is a real run of Cubicle on Claude Code (1.1.0 plus the fixes in [#121](https://github.com/Eternal128/cubicle/pull/121) and [#122](https://github.com/Eternal128/cubicle/pull/122)), with the default `economy` profile (Sonnet). It ran in a new repo with a lead, two builders, QA and a code reviewer. The only request was:

> Build the tip splitter: a splitBill(bill, tipPercent, people) function in tip.js with tests, and make index.html a small form that uses it and shows each person's share.

| What happened | |
| --- | --- |
| The plan | 2 tasks: `splitBill` with tests (Linus), then the form (Ada), which waited for the first to be merged |
| The checks | QA and the code reviewer passed both. The reviewer suggested capping the number of people, and the form task did it |
| The result | 50 tests, all passing. Splitting $84.50 with an 18% tip three ways gives $33.24, $33.24 and $33.23, which adds up to the exact total |
| Time and cost | About 6 minutes, $1.87 for the whole team |

There was no GitHub remote, so each finished task waited on its own local branch. The human merged each branch by hand and pressed **Mark done**. [Watch the whole run at 8× speed](docs/media/cubicle-real-run-8x.mp4).

| The office by day | And by night (press <kbd>t</kbd>) |
| --- | --- |
| ![The office by day: engineering floor, QA lab, review room and auditors' offices](docs/screenshots/office-light.png) | ![The same office at night](docs/screenshots/office-dark.png) |
| **Click anyone** to see what they did, message them, or run a command in their desk | **The task board** shows every task's spec, its checks and its pull request |
| ![Ada's drawer: status, spend, current task, a console and her activity](docs/screenshots/agent-drawer.png) | ![The task board, from backlog to done, with QA and review results on each card](docs/screenshots/task-board.png) |

## Use it

Start the office in any git repo with `cubicle`, or put the first request on the line: `cubicle "Add a dark mode toggle"`.

| Option | What it does |
| --- | --- |
| `--workers <n>` | How many builders, 1 to 8 (default 2) |
| `--port <n>` | Port for the office (default 4747, or the next free one) |
| `--repo <path>` | Work on another repo (default: the current folder) |
| `--branch <name>` | Ship the request as one ticket on your branch (see below) |
| `--no-open` | Don't open the browser |

Tell Dr. Deadline what you'd like built. The lead shows you its plan in **Needs you** first, like Claude Code does: click **Start** (or press <kbd>1</kbd>) to hand out the tasks, or type what to change. Nobody touches the code until you start. Questions from the team come with choices you can click.

Or pick work from your backlog: **From an issue** in the chat lists your repo's open GitHub issues. Hand one to the lead, and the pull request that comes back closes it (`Closes #N`).

Everything else is in **Settings** in the app, and is saved to `.cubicle/config.json` in your repo.

**One ticket, one branch, one pull request.** At work, a ticket often comes with a branch name you have to use. Give it with `--branch`:

```bash
cubicle --branch feature/PROJ-123-add-retry "PROJ-123: Retry failed uploads three times, and show the retry state"
```

The lead splits the ticket into parts, and the builders build them at the same time, each in their own copy. Cubicle folds each finished part into your branch, then checks the whole branch (QA, auditors, review) and opens **one** pull request for it. If two parts change the same lines, the builder of the second part resolves the conflict. Cubicle makes the branch from your base branch, or uses it if it's already on GitHub. Switch your own copy off it first: Cubicle never works in your copy. See [ADR 023](docs/decisions/023-tickets.md).

### Hand work to the team from Claude Code

Keep working in Claude Code as usual, and give the team the bigger jobs. Connect it once, in your project folder:

```bash
claude mcp add cubicle -- npx -y cubicle-ai mcp
```

(If you installed Cubicle with `npm install -g cubicle-ai`, `claude mcp add cubicle -- cubicle mcp` does the same and starts faster.)

Then ask Claude to _"have the team add dark mode"_, or type `/mcp__cubicle__team add dark mode`. Cubicle starts in the background if it isn't running. When the team needs you (the plan to start, a question, a website to allow), Claude shows you the question with its choices and passes on your answer. It never answers for you.

<details>
<summary><b>Configuration reference</b> (<code>.cubicle/config.json</code>)</summary>

<br/>

```json
{
  "workers": 2,
  "costProfile": "economy",
  "turnBudgetUsd": 1,
  "agentBudgetUsd": 5,
  "workerAllowedTools": ["Bash(make e2e:*)"],
  "team": [{ "name": "Ada", "skill": "frontend" }, { "name": "Sam", "skill": "testing", "model": "opus" }],
  "qa": { "enabled": true },
  "reviewer": { "enabled": true }
}
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `workers` | 2 | How many builders, 1 to 8 |
| `team` | Ada (frontend), Linus (backend), Grace (testing), Alan (DevOps), Barbara (docs), … | Name, specialty and model for each builder. When set, its length is the team size |
| `costProfile` | `economy` | Which model and effort each role gets. `economy`: Sonnet for every role but the security audit (Opus); builders start at low effort and step up when work is sent back. `balanced`: Opus also plans and does the last review, and builders start at medium effort. `max`: every agent on `model` (or Claude Code's default), at Claude Code's default effort. Measured in [bench/gates/RESULTS.md](bench/gates/RESULTS.md) |
| `model` | set by `costProfile` | One model for every agent, over the profile's choice (the profile still sets effort). A model set for a seat, `leadModel` or a checker wins over both |
| `turnBudgetUsd` | 1 | Spending cap for one turn. Claude Code checks it between model calls, so a turn can go over by up to one call |
| `rateLimitMaxWaitHours` | 6 | An agent stopped by a Claude plan rate limit waits for the reset and carries on. If the reset is further off than this, or unknown, Cubicle asks you |
| `agentBudgetUsd` | 5 | Total cap per agent. At the cap, the agent stops and asks you to raise it. Click the spend in the top bar to see each agent against it, and what each task cost |
| `qa`, `reviewer`, `security`, `accessibility`, `performance` | all on | The checkers. `{ "enabled": false }` turns one off. To set a `name` or `model`, keep `"enabled": true` next to it: without it, the checker is off |
| `testCommand` | the detected test command | The command Cubicle runs to check QA's work. Builders and QA may run it, and the detected test, lint, type-check and build commands, when each is a plain command |
| `workerAllowedTools` | none | Extra commands builders may run, beyond the project's own (for example `Bash(make e2e:*)`) |
| `baseBranch` | your current branch | Where new branches start from |
| `officeName` | none | A name for the office, shown in the top bar and the tab |
| `mcpServers` | none | Extra MCP servers for agents: `{ "command": "npx", "args": [...] }` or `{ "url": "https://..." }`, each with `"for": ["worker"]` (or `"lead"`) |
| `env` | none | Environment variables for every agent, like test API keys. Shown masked in the app |
| `passEnv` | none | Variables from your shell that agents get even though they look secret, like `["NPM_TOKEN"]` |
| `keepAgentsRunning` | true | When you close Cubicle, agents in the middle of a turn finish it, and Cubicle picks them back up next time |
| `nudgeAfterMinutes` | 10 | An agent that makes no tool call on its task for this long gets one nudge. After as long again, it lands in Needs you. A tool call that runs longer than this counts as quiet |
| `approvePlans` | true | Show you each plan and wait for Start before handing out tasks |
| `sandbox` | on, package registries allowed | `{ "enabled": true, "allowedDomains": ["registry.npmjs.org", "*.example.com"] }`: run agents' commands in Claude Code's sandbox, reaching only these websites |
| `runtime` | `"claude"` | Which agent runs the team: `"claude"` (Claude Code), `"agent-sdk"` (Claude Code through the Agent SDK, [paid from an API key](#running-on-an-api-key)) or `"codex"` (OpenAI's Codex CLI, [experimental](#using-codex-instead-of-claude-code-experimental)) |

Cubicle also detects your stack from `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml` and friends (languages, frameworks, and your test, lint and build commands) and tells every agent. It keeps its state in `.cubicle/` and hides that folder from `git status` without changing your `.gitignore`.

</details>

<details>
<summary><b>Keyboard shortcuts</b></summary>

<br/>

| Key | Action |
| --- | --- |
| <kbd>c</kbd> | Show or hide the chat |
| <kbd>b</kbd> / <kbd>a</kbd> | Task board / activity |
| <kbd>1</kbd>–<kbd>9</kbd> | Open an agent's drawer |
| <kbd>,</kbd> | Settings |
| <kbd>t</kbd> / <kbd>m</kbd> | Light or dark / sound on or off |
| <kbd>+</kbd> <kbd>-</kbd> <kbd>0</kbd>, arrows | Zoom, fit, move around the office |
| <kbd>/</kbd> | Jump to the chat box |
| <kbd>?</kbd> | All shortcuts |

</details>

## Running on an API key

Claude Code uses your Claude plan. To pay with an Anthropic API key instead (API credits, or billing by the token), run the team through the Agent SDK:

1. Create a key at [platform.claude.com](https://platform.claude.com/settings/keys) and set it in the shell you start Cubicle from: `export ANTHROPIC_API_KEY=...`
2. Install the Agent SDK next to Cubicle: `npm install -g @anthropic-ai/claude-agent-sdk@0.3.335`. It's about 400 MB, so Cubicle doesn't bring it along. With `npx`, start Cubicle with `npx -p cubicle-ai -p @anthropic-ai/claude-agent-sdk@0.3.335 cubicle` instead.
3. In `.cubicle/config.json`, add `"runtime": "agent-sdk"`.
4. Run `cubicle doctor`. It checks for the SDK and the key instead of Claude Code.

It's the same Claude Code, with the same tools, sandbox and checks. Two differences: turns stop when Cubicle closes, and a message sent mid-turn waits for the next turn. See [ADR 025](docs/decisions/025-agent-sdk-runtime.md).

## Using Codex instead of Claude Code (experimental)

Cubicle can run the team on [OpenAI's Codex CLI](https://github.com/openai/codex) instead of Claude Code. Same office, same roles, same tools and checks; a different brain.

> **Experimental.** It's built from Codex's source and docs (version 0.173.0) and tested against a fake `codex`, but it hasn't been run against the real CLI yet. Try it on a repo you don't mind, and please [report](https://github.com/Eternal128/cubicle/issues) what happens.

1. Install Codex and sign in: `npm install -g @openai/codex`, then `codex login` (or set `CODEX_API_KEY`).
2. In `.cubicle/config.json`, add `"runtime": "codex"`. To pick a model, set `"model"` to a Codex model name. Claude names like `"sonnet"` are ignored, so Codex uses its default.
3. Run `cubicle doctor`. It checks for `codex` and your sign-in instead of Claude Code.

What's different from Claude Code:

| | Claude Code | Codex |
| --- | --- | --- |
| Cost | Dollars, with per-turn and per-agent caps | **Tokens only.** Cost shows as "Unknown", and the $ budgets can't stop an agent. Watch the token counts in each agent's panel |
| Network for commands | The websites you allow | **None**, for every agent, even with the sandbox off. `npm install` and the like fail, so commit dependencies or install them before you start |
| Files | Builders write in their desk | The same, with Codex's own sandbox. The lead, reviewer and auditors are read-only |
| Your Codex config | n/a | `~/.codex/config.toml` and your rules files are ignored, so they can't widen an agent's limits |
| Messages mid-turn | Delivered right away | Wait for the agent's next turn |
| Closing Cubicle | Agents finish their turn | Turns stop with Cubicle |
| Reading key folders (`~/.ssh`) | Blocked | Not blocked (no network to send them anywhere) |

If your ChatGPT account adds "Co-authored-by: Codex" to commits, Cubicle refuses them at the pull request, as it does any AI attribution. Turn that off in your Codex settings, or sign in with an API key. The mapping, and everything that still needs checking against the real CLI, is in [ADR 022](docs/decisions/022-codex-runtime.md).

## Reports and audit export

`cubicle report` answers three questions from your repo's saved history: what did the agents do, what did the checks catch, and what did it cost? Run it in your repo. It reads `.cubicle/` and changes nothing.

```text
$ cubicle report
Cubicle report: shop
All time, up to 2026-11-06 00:00 UTC

Tasks
  Done (merged)           1
  Ready for you           1
  In checks               1
  Open                    1

Pull requests
  Opened                  3
  Merged                  1

Checks
  QA                      1 of 2 tasks passed first time, 1 sent back (1 time)
  Review                  1 of 2 tasks passed first time, 1 sent back (1 time)
                          Findings: 1 required, 1 optional, 1 nit
...
Cost
  Total                   $3.15
  Lead                    $0.30
  Builders                $2.00
  ...
  Per merged PR           $3.15 (all spend / 1 merged PR)
```

It also counts QA's test runs (and how many Cubicle ran itself), and your decisions: questions answered or dismissed, and plans started or changed.

| Option | What it does |
| --- | --- |
| `--since <date>` | Only what happened from that date on: `2026-11-01` (the start of the day, UTC), or a time like `2026-11-01T09:00:00Z` |
| `--json` | Print the whole report as JSON, every row included |
| `--csv <folder>` | Also write an audit export: `tasks.csv`, `checks.csv`, `findings.csv`, `decisions.csv` and `costs.csv` |
| `--repo <path>` | Report on another repo (default: the current folder) |

The CSV files follow RFC 4180, so names with commas or quotes open correctly in a spreadsheet. Text that a spreadsheet would run as a formula (it starts with `=`, `+`, `-` or `@`) gets a leading `'`.

**Cost per task** comes from what Cubicle saves on each task: the builder's turns and each check's. Tasks from before Cubicle saved it say "not recorded" rather than guess. The totals per role and per merged PR (all spend divided by merged PRs) count everything.

The export holds task text and review findings, so treat it like your code: it stays on your machine unless you share it.

## Safety

Cubicle is built so a confused or misbehaving agent can't do real damage:

- **No keys in your history.** Before Cubicle pushes a branch, it scans every commit on it for private keys and API tokens (AWS, GitHub, Anthropic, OpenAI, Stripe, Slack, Google, npm), and refuses to push one, even if a later commit deleted it.
- **Agents can't push or merge.** `git push`, `git merge`, `gh pr merge` and `rm -rf` are always denied. Cubicle pushes a builder's own `feat/` branch only when it opens their PR, and your ticket branch only once every part is in and checked.
- **Each builder works in its own worktree.** The lead can read your repo but can't edit it.
- **Skills follow the same rules.** Each agent gets its role's skills (Cubicle's editions of [agent-skills](agent-skills/README.md)), rewritten so they never tell an agent to push, branch, browse or wait for you mid-turn. Where a skill and the agent's brief disagree, the brief wins. See [ADR 024](docs/decisions/024-agent-skills.md).
- **Every command runs in a sandbox.** Agents' commands, and any script they start, use Claude Code's own sandbox: they write only in the agent's desk, can't read `~/.ssh`, `~/.aws` or other key folders, and reach only the websites you allow (package registries to start). An agent that needs another site asks you, and you allow it with one click. If the sandbox can't start, the agent doesn't run. Agents can't edit Claude Code's own config (`.claude/`, `.mcp.json`) to loosen their limits, and QA, the reviewer and the auditors ignore the settings in the branch they check. See [ADR 020](docs/decisions/020-sandboxed-commands.md).
- **Your shell's secrets stay yours.** Agents don't get tokens, keys, passwords or URLs with passwords in them from your environment, unless you pass them on.
- **Spending caps** apply per turn and per agent.
- **It only runs on your own machine.** The server listens only on `127.0.0.1` and rejects requests from other sites. Each agent's tool access needs a secret that changes every run.
- **No AI attribution in your history.** Cubicle refuses commits with AI co-author lines. It pushes only `feat/…` branches, or a ticket branch you named yourself.

What leaves your machine (no telemetry, ever), how each agent is contained, and the risks that are still yours are in the [threat model](docs/threat-model.md). To report a vulnerability, see [SECURITY.md](SECURITY.md).

## FAQ

**What does it cost?**
Cubicle is free and MIT-licensed. The agents are Claude Code, so they use your Claude subscription or API key, as Claude Code does on its own. Every agent has a spending cap ($1 per turn and $5 in total by default), and the top bar shows the running total. The default `economy` cost profile runs every role on Sonnet except the security audit, which stays on Opus. On Cubicle's benchmark it did every task the all-Opus team did, for about half the cost. Each builder and checker also starts every new task with a fresh session, so it doesn't pay to re-read old ones. Set `"costProfile": "max"` for every agent on the top model. The [browser demo](https://cubicle-rho.vercel.app) costs nothing.

**Does my code leave my machine?**
Cubicle runs locally and sends nothing anywhere: no account, no telemetry. The agents are Claude Code, which sends what it reads to Anthropic to do its work, just as when you use Claude Code yourself. Branches and pull requests go to your GitHub. The hosted demo runs entirely in your browser, and a test checks it makes no API calls.

**Can an agent push to `main` or merge something?**
No. See [Safety](#safety).

**Do I need GitHub?**
No. Without a GitHub remote, finished work waits on local branches for you to review. With GitHub and `gh`, you get pull requests. Cubicle also passes your review comments, failing CI and merge conflicts back to the builder who wrote the code.

**What happens if I close it?**
Agents in the middle of a turn finish it, and the next start picks them back up. To stop everyone instead, click **Stop team** first.

**How is this different from running a few Claude Code terminals?**
Terminals don't plan, coordinate or check each other's work. Cubicle gives each agent a role, its own branch and its own tools. It checks every handoff and keeps one board of who's doing what. Visualizers show you sessions you started yourself; Cubicle runs the team.

**Does it work on Windows?**
It's built and tested on macOS and Linux. Windows hasn't been tested yet, and reports are welcome.

<details>
<summary><b>Troubleshooting</b></summary>

<br/>

| Problem | Fix |
| --- | --- |
| Cubicle won't start | Run `cubicle doctor` and fix the ✗ items |
| Port 4747 is busy | Cubicle tries the next free port on its own, or pass `--port` |
| A desk shows "Stuck" | Click the desk to see what failed, then **Nudge** the agent |
| A PR shows "Open PR" instead of a number | `gh` isn't signed in, so Cubicle pushed the branch and linked GitHub's "open a pull request" page. Run `gh auth login` |
| A task stays "In review" after you merge | Cubicle checks GitHub every minute. Click **Check PRs** on the task board to check right away |
| An agent asks you to raise its budget | Raise **Budget per agent** in Settings (<kbd>,</kbd>) |
| Agents won't start: "Sandbox is required" | Claude Code's sandbox can't run here. On Linux install `bubblewrap` and `socat` (`cubicle doctor` gives the command); on Windows use WSL2. Or turn the sandbox off in Settings |
| "This repo has Cubicle's own files committed to git" | The repo came with a `.cubicle/` folder. Its settings could start programs on your machine, so Cubicle doesn't read it. The message gives the command to delete it, or to take it out of git if it's yours |
| Something else | Look in `.cubicle/cubicle.log`, and please [open an issue](https://github.com/Eternal128/cubicle/issues) |

</details>

## Contributing

Contributions are welcome. To run it from source:

```bash
git clone https://github.com/Eternal128/cubicle.git
cd cubicle
npm install      # installs, builds, and turns on the git hooks
npm run dev      # the simulated team with hot reload: http://localhost:5173
npm test         # unit, integration and system tests
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and [AGENTS.md](AGENTS.md) for the house rules. Every big design choice has a short write-up in [docs/decisions/](docs/decisions/).

## Roadmap

- [ ] **Docker sandboxes:** run each agent in its own container
- [ ] **More brains:** other coding agents behind the same runtime interface (Codex is in, [experimental](#using-codex-instead-of-claude-code-experimental))
- [ ] **Windows support,** tested in CI

## License

[MIT](LICENSE) © 2026 [James William Hanzell](https://github.com/Eternal128)
