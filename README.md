<div align="center">

# Cubicle

**Run a small team of AI coding agents on your repo, and watch them work in a pixel-art office.**

A lead plans the work. Workers each get a desk, their own copy of the code and their own branch, and open pull requests.
You answer their questions and merge what you like.

![The Cubicle office: the lead walks over to hand out tasks while two workers type at their desks](docs/screenshots/office-demo.gif)

### [▶ Try the live demo](https://cubicle-rho.vercel.app)

_Runs right in your browser: tell Dr. Deadline what to build and watch the team plan it, build it, and ask you questions. No sign-up, no cost._

[![CI](https://github.com/Eternal128/cubicle/actions/workflows/ci.yml/badge.svg)](https://github.com/Eternal128/cubicle/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Node](https://img.shields.io/badge/node-%E2%89%A522.12-3c873a)
![License](https://img.shields.io/badge/license-MIT-blue)

Built from scratch by [James William Hanzell](https://github.com/Eternal128)

</div>

---

## Contents

1. [What is Cubicle?](#what-is-cubicle)
2. [See it](#see-it)
3. [Try the demo](#try-the-demo)
4. [How it works](#how-it-works)
5. [Why it's built this way](#why-its-built-this-way)
6. [Architecture](#architecture)
7. [Use it on your own repo](#use-it-on-your-own-repo)
8. [Safety](#safety)
9. [Tests](#tests)
10. [What's next](#whats-next)
11. [About me](#about-me)

---

## What is Cubicle?

### The very simple version

Imagine you're the boss of a tiny office.

- **Dr. Deadline** is your team lead: a theatrical evil-genius boss with a purple cape and a gold monocle (all bark, no bite). You tell him what you want: _"Add a dark mode to my website."_
- Dr. Deadline thinks it over, writes each job on a sticky note on the whiteboard, and walks over to hand one to each worker.
- **Ada** and **Linus** are the workers, and each has a specialty: Ada is the frontend person, Linus the backend person (add more workers and you get a tester, a DevOps engineer and a docs writer). Dr. Deadline gives each job to whoever it suits. Each sits at their own desk with their own copy of the project, so they never bump into each other's work.
- When a worker finishes, they put their work on the **review table** and walk to Dr. Deadline's office to tell him.
- If you (or a review bot) leave a comment on the work, the worker who made it **walks back to the review table, picks it up, fixes it** and writes you a reply.
- If someone is stuck, they **raise their hand** (a little "?" pops up over their head) and wait for you to answer.
- **You** look at the finished work and decide whether to keep it. Nobody else can.

That's Cubicle. The workers are AI coding agents ([Claude Code](https://claude.com/claude-code)), the sticky notes are tasks, the copies of the project are git branches, and the finished work is pull requests on GitHub.

### The slightly longer version

Cubicle is a local app you run inside any git repository. It starts a small team of Claude Code agents and opens an office in your browser where you can watch them, live:

| You see | What's really happening |
| --- | --- |
| Dr. Deadline walks to the whiteboard | The lead agent created a task through Cubicle's tools |
| Dr. Deadline walks to Ada's desk | The task was assigned. Cubicle made Ada a git worktree on `feat/<task-name>` |
| Ada types, her monitor lights up, her tag says "Editing src/theme.ts" | Claude Code is running in Ada's worktree, streaming what it does |
| Ada carries a paper to the review table | Cubicle pushed her branch and opened a pull request |
| Ada walks back to the review table and sits down to type | Someone commented on her PR. She's fixing it, then she'll reply and push to the same PR |
| A purple "?" over Linus | Linus asked you something. It's waiting in **Needs you** |
| Workers relax on the sofa | They're free, and cost nothing while they wait |

---

## See it

**Light mode is the default.** Press <kbd>t</kbd>, or click the moon, for the night office.

| Day | Night |
| --- | --- |
| ![The office by day, with the lead walking between desks](docs/screenshots/office-light.png) | ![The office at night, with starry windows and glowing monitors](docs/screenshots/office-dark.png) |

**When an agent needs you,** it stops and asks. The question shows up at the top, and their name tag turns purple.

![Linus asks whether shipping estimates should count business days or calendar days](docs/screenshots/needs-you.png)

**Click any desk** to see everything that agent did: what they said, every tool they used, and what each turn cost.

![The activity drawer for Linus, listing each step he took](docs/screenshots/agent-drawer.png)

---

## Try the demo

**The quickest way:** open the [live demo](https://cubicle-rho.vercel.app). It's the same office and engine, running in your browser.

To run it on your own machine instead: the demo runs a pretend team on a pretend online store. **No API key, no Claude account, no cost.** It goes through the same engine and checks as the real thing; only the "brain" is scripted.

You need [Node.js](https://nodejs.org) 22.12 or newer and Git. Then, in any folder:

```bash
npx @eternal128/cubicle --demo
```

Or from a clone of this repo: `npm install` (it also builds the app), then `npm run demo`.

Your browser opens the office. Click the suggested request in the chat, then watch Dr. Deadline plan the work, Ada and Linus build it, and Linus stop to ask you a question.

---

## How it works

### One request, start to finish

```mermaid
sequenceDiagram
    actor You
    participant UI as Office (browser)
    participant S as Cubicle server
    participant L as Dr. Deadline (lead agent)
    participant W as Ada (worker agent)
    participant G as git + GitHub

    You->>UI: "Add a dark mode toggle"
    UI->>S: POST /api/messages
    S->>L: start a turn with the message
    L->>S: create_task, assign_task (MCP tools)
    S->>G: git worktree add .cubicle/desks/ada -b feat/add-a-dark-mode-toggle
    S->>W: start a turn: "you have a task"
    W->>W: read, edit, test, commit (in its own worktree)
    W->>S: open_pull_request (MCP tool)
    S->>G: check commits, git push, gh pr create
    S->>L: "Ada opened PR #12"
    S-->>UI: every step, live (Server-Sent Events)
    You->>G: leave a review comment
    S->>G: reads new reviews and comments
    S->>W: "Review feedback on PR #12: …"
    W->>W: fix, test, commit
    W->>S: reply_to_review, open_pull_request
    S->>G: gh pr comment, git push (same PR)
    You->>G: merge
    S->>G: notices the merge → task Done, desk cleaned up
```

### The agent loop, in plain words

Every agent has an **inbox**. It sleeps until something arrives: your message, a new task, or the answer to a question. Then Cubicle runs one **turn**:

1. Put everything in the inbox into a prompt.
2. Run Claude Code headless (`claude -p --output-format stream-json`), **resuming that agent's own session** so it remembers earlier turns.
3. Stream every event to the office: thinking, "Editing src/theme.ts", "Running npm test", and the cost.
4. The agent changes the world **only through Cubicle's tools** (plus its file tools, inside its own folder).
5. When the turn ends, the agent goes idle until the next message.

Messages don't have to wait for the turn to end. If you (or a teammate) message an agent mid-turn, Cubicle hands it straight to Claude Code, which picks it up after the current step. Your message shows **Sent**, then **Seen by Ada** the moment Claude Code echoes it back. Message anyone from the chat's **To** menu.

### The agents' tools

Cubicle runs an [MCP](https://modelcontextprotocol.io) server with one endpoint per agent. Each role only sees its own tools.

| Tool | Dr. Deadline (lead) | Workers | What it does |
| --- | :-: | :-: | --- |
| `list_tasks` | ✓ | ✓ | The board: every task, who has it, its PR |
| `create_task` | ✓ | | Write up a task **with its spec**: goal, acceptance criteria, edge cases, risk tier. Cubicle checks it before it can be assigned. |
| `edit_task` | ✓ | | Fix a task nobody has started yet |
| `assign_task` | ✓ | | Give a task to a free worker. Cubicle makes their branch and wakes them. |
| `get_my_task` | | ✓ | Read your task and branch |
| `update_task` | | ✓ | Say you've started, with a one-line note |
| `open_pull_request` | | ✓ | Hand over the build: evidence for every acceptance criterion and how it was tested. Cubicle checks it, adds the checklist to the PR, pushes and opens it. |
| `report_tests` | | | **QA only:** hand back a tested task, pass or fail. Cubicle checks QA touched only test files, runs your test command itself, and pushes QA's tests to the PR. |
| `submit_review` | | | **Reviewer and auditors only:** approve a task or request changes, with findings by severity. Cubicle checks the verdict matches the findings and that nothing was changed. |
| `reply_to_review` | | ✓ | Reply on the PR to the review feedback: what changed, and anything it disagreed with |
| `send_message` | ✓ | ✓ | Talk to a teammate, or to you |
| `ask_human` | ✓ | ✓ | Ask you a question and wait |

Each agent's drawer also has a **console**: run a command in that worker's desk (`git status`, `npm test`, `npm run dev`) and watch the output. Dev-server addresses become links.

Every input is checked with [zod](https://zod.dev). When something isn't allowed, the tool answers with a sentence the model can act on, like _"Ada is busy with task_3. Pick a free worker, or wait."_ The agent reads it and corrects itself.

---

## Why it's built this way

Every big choice came from asking _"what could go wrong?"_ Each one has a short write-up in [`docs/decisions/`](docs/decisions/).

| Problem | What could go wrong | What Cubicle does |
| --- | --- | --- |
| **Agents trip over each other** | Two agents edit the same files and wreck each other's work, or yours | Each worker gets its own **git worktree** on its own branch. Your checkout is never touched. ([ADR 001](docs/decisions/001-git-worktrees.md)) |
| **Guessing what the AI meant** | Parsing chat text for "I'm done" breaks the moment the model words it differently | Agents act through **typed, validated MCP tools**. ([ADR 002](docs/decisions/002-agents-act-through-mcp.md)) |
| **A demo that costs money** | Nobody tries a tool that needs an API key and a credit card | The core talks to two small interfaces, so a **scripted team** can stand in for Claude Code and an **in-memory repo** for git. Same engine, zero cost. ([ADR 003](docs/decisions/003-ports-and-adapters.md)) |
| **Reinventing a coding agent** | Building file tools, a shell and permissions from scratch is a whole project | Cubicle **drives Claude Code headless** and resumes each agent's session. ([ADR 004](docs/decisions/004-headless-claude-code.md)) |
| **Agents burning money while idle** | Polling loops ("anything for me?") cost tokens all day | Turns are **event-driven**: an idle agent costs nothing. ([ADR 005](docs/decisions/005-event-driven-turns.md)) |
| **A laggy office** | The UI falls out of sync with the team | One store, **one typed event per change**, streamed over Server-Sent Events. ([ADR 006](docs/decisions/006-server-sent-events.md)) |
| **Unreviewed code shipping** | An agent merges its own work | **There is no merge tool.** Pushing is only possible through `open_pull_request`. You merge. ([ADR 007](docs/decisions/007-never-merge.md)) |
| **A heavy, untestable UI** | A game engine for an office view is overkill and hard to test | **Pixel art drawn as SVG**, with pure, unit-tested layout, walking routes and sprites. ([ADR 008](docs/decisions/008-svg-office.md)) |
| **Review comments nobody acts on** | The human fixes every nit, or re-explains it as a new task | **Feedback goes back to the agent who wrote the code**, who fixes it, replies and updates the same PR. Its replies carry a hidden marker so they never loop. ([ADR 009](docs/decisions/009-review-comment-loop.md)) |

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["Office UI<br/>React + pixel-art SVG"]
    end

    subgraph Server["Cubicle server (Node)"]
        HTTP["http/<br/>REST + SSE"]
        MCP["mcp/<br/>tools per role"]
        CORE["core/<br/>store · task state machine<br/>tool host · orchestrator"]
        RT["runtime/<br/>AgentRuntime port"]
        WS["workspace/<br/>Workspace port"]
    end

    subgraph Adapters
        CC["Claude Code CLI"]
        SCR["Scripted team<br/>(demo, tests)"]
        GIT["git worktrees + gh"]
        MEM["In-memory repo<br/>(demo, tests)"]
    end

    UI <-->|REST + SSE| HTTP
    HTTP --> CORE
    MCP --> CORE
    CORE --> RT
    CORE --> WS
    RT --> CC
    RT --> SCR
    WS --> GIT
    WS --> MEM
    CC -.->|calls tools| MCP
```

**Ports and adapters.** The core never touches Claude Code, git or HTTP directly. It uses two small interfaces, and `app.ts` is the only file that picks the real or demo version of each.

**A task state machine.** A task can only move `backlog → spec ready → assigned → in progress → checks → ready for you → done` (plus rework paths). Every change goes through one function, so a task can't skip a step or quietly reopen.

**Checked handoffs.** A task moves on when Cubicle has checked the facts, not when an agent says it's done:
- **The spec:** acceptance criteria, and a risk tier. A task that touches sign-in, payments, data, infrastructure, security or a public API is raised to high risk automatically, from its words and from the files the PR touches.
- **The build:** evidence for every criterion, and how it was tested.
- **The rules:** listed files must exist, quoted rules must really be in `AGENTS.md`, and a branch can't delete or move away the tests on main.

([ADR 012](docs/decisions/012-checked-handoffs.md))

**One store.** All state lives in `core/store.ts`. Every change becomes a typed event, sent to the browser and appended to `.cubicle/events.jsonl`. That log will power session replay.

### The office

The office is pure fun, but it's built carefully:

- **`layout.ts`** places rooms and desks for any team size, from 1 to 8 workers.
- **`paths.ts`** defines the aisles and the corridor, and routes every walk along them. A test checks that **no walk between any two places ever crosses a wall**, for every team size.
- **`choreography.ts`** decides who walks where from each state change: the lead to the whiteboard for a new task, a worker to the review table with a PR, free workers to the sofa.
- **`pixel/`** holds the 12×17 characters (front, back and side, with walk and typing frames) and the furniture. Each sprite is drawn from a text grid, one character per pixel, and colours come from CSS variables, which is how the office turns to night in dark mode.

### Folders

```
cubicle/
├── src/
│   ├── shared/          Types and zod schemas used by both server and UI
│   ├── server/
│   │   ├── core/        Store, task state machine, tool host, orchestrator, prompts
│   │   ├── mcp/         The MCP server: tools per role
│   │   ├── runtime/     Claude Code runner, stream parser, scripted demo team
│   │   ├── workspace/   git worktrees + gh, in-memory repo, attribution checks
│   │   ├── http/        REST, live events, localhost-only security checks
│   │   ├── app.ts       Wires it all together
│   │   └── cli.ts       The `cubicle` command
│   └── web/
│       ├── office/      The pixel-art office, people, walking, sprites
│       ├── board/       Task board
│       ├── panels/      Chat, Needs you, agent activity drawer
│       └── data/        Live state over Server-Sent Events
├── test/                unit · integration · system · e2e (Playwright)
└── docs/
    ├── plan.md          The plan: goals, design, phases
    └── decisions/       Why each big choice was made
```

---

## Use it on your own repo

You need:

| Tool | Why |
| --- | --- |
| Node.js 22.12+ | Runs Cubicle |
| Git | Worktrees and branches |
| [Claude Code](https://claude.com/claude-code), signed in | The agents' brains |
| [GitHub CLI](https://cli.github.com) (`gh`), signed in | Opening pull requests. If your repo has no GitHub remote, finished work waits on a local branch for you to review instead. |

**The quickest way: one command, nothing to install.** In your project folder, give the team its first job:

```bash
npx @eternal128/cubicle "Add a CONTRIBUTING.md with setup, test and PR steps"
```

It downloads Cubicle, checks your setup, opens the office in your browser, and the team starts on your request, the way `claude "…"` starts Claude Code. If anything is missing, it says how to fix it. Leave out the request to just open the office.

To use it every day, install the command instead:

**1. Install the `cubicle` command:**

```bash
npm install -g @eternal128/cubicle
```

(Or skip installing and run `npx @eternal128/cubicle` in your project each time.) Each [release](https://github.com/Eternal128/cubicle/releases) also has the package attached, if you'd rather install that file. To build it yourself from a clone:

```bash
git clone https://github.com/Eternal128/cubicle.git
cd cubicle
npm install
npm install -g .
```

**2. Check your setup.** In your project:

```bash
cubicle doctor
```

It checks Node, Git, the repo, Claude Code, your GitHub remote and `gh`, and says exactly how to fix anything missing.

**3. Start the office** in your project folder:

```bash
cubicle
```

or with the first request straight away: `cubicle "Add a dark mode toggle"`.

Then tell Dr. Deadline what you'd like built. Start small: _"Add a CONTRIBUTING.md with setup, test and PR steps"_ is a good first task.

Dr. Deadline plans first and shows you the plan in **Needs you**, the way Claude Code shows a plan before it starts. Click **Start** (or press <kbd>1</kbd>) and the tasks go out. To change something, type what to change instead; you'll get the new plan back. Nobody touches the code until you start. To skip this step, turn off "Ask me before starting a plan" in Settings.

When an agent asks you something, it usually gives you choices: click one, or type your own answer.

**Or use the team from your own Claude Code.** Keep working in Claude Code as usual, and hand the team the bigger jobs. Connect it once, in your project folder:

```bash
claude mcp add cubicle -- cubicle mcp
```

Then ask Claude to _"have the team add dark mode"_, or type `/mcp__cubicle__team add dark mode`. Claude hands it to Dr. Deadline, starts Cubicle in the background if it isn't running, and gives you the office's link. When the team needs you (the plan to start, a question, a website to allow), Claude shows you the question and its choices and passes on your answer. It never answers for you. An office Claude started closes when your Claude Code session ends. Agents mid-task finish on their own, and the next start picks them up.

**Settings** are in the app: click the gear (or press <kbd>,</kbd>) to add, remove or rename workers, pick each one's specialty and model, set spending caps and name the office. Changes apply at once. The **Setup** tab checks your machine, the same as `cubicle doctor`, and gives you the command to fix anything missing.

They're saved in `.cubicle/config.json` inside your repo, which you can also edit by hand:

```json
{
  "workers": 2,
  "model": "sonnet",
  "turnBudgetUsd": 1,
  "agentBudgetUsd": 5,
  "workerAllowedTools": ["Bash(make test:*)"],
  "team": [{ "name": "Ada", "skill": "frontend" }, { "name": "Sam", "skill": "testing", "model": "opus" }]
}
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `workers` | 2 | How many workers, 1 to 8 |
| `team` | Ada (frontend), Linus (backend), Grace (testing), Alan (DevOps), Barbara (docs), … | Name, specialty and model for each worker. When set, its length is the team size. Specialties: `frontend`, `backend`, `testing`, `devops`, `docs`. |
| `model` | Claude Code's default | Which Claude model the agents use |
| `turnBudgetUsd` | 1 | Spending cap for a single turn. Claude Code checks it between model calls, so a turn can go over by up to one call. |
| `agentBudgetUsd` | 5 | Total cap per agent. At the cap, the agent stops and asks you to raise it. |
| `workerAllowedTools` | none | Extra commands workers may run, like your project's test command |
| `baseBranch` | your current branch | Where new branches start from |
| `officeName` | none | A name for the office, shown in the top bar and the tab |
| `approvePlans` | `true` | Show you each plan and wait for Start before handing out tasks |
| `sandbox` | on, package registries allowed | `{ "enabled": true, "allowedDomains": ["registry.npmjs.org", "*.example.com"] }`: run agents' commands in Claude Code's sandbox, reaching only these websites |
| `mcpServers` | none | Extra MCP servers for agents, by name: `{ "command": "npx", "args": [...] }` or `{ "url": "https://..." }`, each with `"for": ["worker"]` (or `"lead"`) |
| `env` | none | Environment variables for every agent's Claude Code process, like test API keys. Shown masked in the app. |
| `passEnv` | none | Names of variables from your shell that agents get even though they look secret, like `["NPM_TOKEN"]`. Agents don't get tokens, keys, passwords or URLs with a password in them from your shell otherwise; Cubicle lists the ones it held back when it starts. |

Cubicle also **detects your stack** from `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml` and friends: languages, frameworks, and your test, typecheck, lint and build commands. Every agent is told this, and Settings → Project allows those commands for workers in one click.

Cubicle keeps its state in `.cubicle/` and hides it from `git status` without changing your `.gitignore`.

**Closing Cubicle doesn't stop the work.** Press <kbd>Ctrl</kbd>+<kbd>C</kbd> (or close the terminal) while an agent is mid-turn and it finishes that turn on its own. The terminal tells you who's still working. Start Cubicle again and it picks them back up: it catches up on everything they did, and the office shows "Ada kept working while Cubicle was closed." While Cubicle is closed, agents can still code, test and commit, but they can't open PRs or message anyone. When Cubicle is back, it tells them to finish. To stop everyone instead, click **Stop team** first, or turn this off in Settings → Running.

### Troubleshooting

| Problem | Fix |
| --- | --- |
| Cubicle won't start | Run `cubicle doctor` and fix the ✗ items. |
| Port 4747 is busy | Cubicle tries the next free port on its own, or pass `--port`. |
| A desk shows "Stuck" | Click the desk to see what failed, then **Nudge** the agent. |
| A PR shows "Open PR" instead of a number | `gh` isn't signed in, so Cubicle pushed the branch and linked GitHub's "open a pull request" page. Run `gh auth login` to have PRs opened for you. |
| A task stays "In review" after you merge | Cubicle checks GitHub every minute. Click **Check PRs** on the task board to check right away. |
| An agent asks you to raise its budget | Raise `agentBudgetUsd` in `.cubicle/config.json` and restart Cubicle. |
| Something else went wrong | Look in `.cubicle/cubicle.log`, and please open an issue. |

---

## Safety

| Risk | Guard |
| --- | --- |
| An agent edits your own checkout | Workers only work in `.cubicle/desks/<name>`. The lead can read the repo but can't edit it. |
| A command (or a script it starts) reaches past its desk | On by default: every agent's commands run in **Claude Code's sandbox**. They can write only in the agent's desk, can't read `~/.ssh`, `~/.aws` or other key folders, and reach only the websites in Settings (package registries to start). When one needs another site, the agent asks you, and you allow it with one click. If the sandbox can't start, the agent doesn't run. Nothing to install on a Mac; Linux needs `bubblewrap` and `socat`, Windows needs WSL2. See [ADR 020](docs/decisions/020-sandboxed-commands.md). |
| An agent runs something dangerous | Each role has a **tool allow-list**. `git push`, `git merge`, `gh pr merge` and `rm -rf` are always denied, and chained shell commands need approval, so they're refused. |
| Another program acting as an agent | Each agent's tool endpoint needs a secret that's new every run, handed to Claude Code in a private file, never on the command line. |
| An agent leaking your shell's secrets | Agents get your shell's environment minus anything that looks secret (tokens, keys, passwords, URLs with a password). Claude Code's own variables (`CLAUDE_*`, `ANTHROPIC_*`) are kept. You choose what else to give them (`env`, `passEnv`). |
| Runaway cost | A spending cap per turn and per agent. At the cap the agent stops and raises a question. |
| Bad branches or AI-attributed commits | `open_pull_request` refuses any branch that isn't `feat/<name>`, and any commit with an AI co-author line. |
| Merging unreviewed code | There is no merge tool. You merge. |
| A web page poking at Cubicle | The server only listens on `127.0.0.1` and rejects requests from other hosts or origins, which blocks DNS rebinding and cross-site requests. |

---

## Tests

```bash
npm test          # 124 unit, integration and system tests (about 5 seconds)
npm run e2e       # browser tests with Playwright (after npm run build)
npm run typecheck # server and UI
```

| Layer | What it proves |
| --- | --- |
| **Unit** | Task state machine, branch names, attribution detection, stream-json parsing, prompts, office layout, walking routes, sprites, UI state |
| **Integration** | The tools work through a **real MCP client**; git worktrees work against a **real temporary repo**; the HTTP API rejects other hosts and origins |
| **System** | A whole scripted team goes from one message to every task merged, deterministically |
| **End to end** | In a real browser: send a request, answer the agent's question, see every PR merged, open an agent's activity, switch themes |
| **Live** | Real Claude Code agents on a real GitHub repo (see below) |

CI runs type checks, tests and the build on Node 22 and 24, and the browser tests on every pull request. Tagging a version builds, tests and smoke-tests the package before publishing a release.

### Tested live

Every one of these ran with real Claude Code agents against a real, private GitHub repository:

| Scenario | What happened |
| --- | --- |
| Two workers at once | The lead split one request into two tasks and handed them out together. Both workers built in parallel, each in their own worktree. |
| Real pull requests | Each worker committed, and Cubicle pushed the branch and opened the PR on GitHub. The PRs had clean `feat/` branches, a description and test notes, and no AI attribution lines. |
| Asking the human | A worker used `ask_human` before writing, waited, and used the exact answer in its work. |
| Restart mid-task | Cubicle was killed while a worker was writing a file. After a restart, the worker resumed its own session and finished the PR. No agent processes were left behind. |
| Review comments | A review comment left on a real PR went back to the worker who wrote it. She added the test it asked for, committed, replied on the PR and pushed to the same PR. Her own reply didn't send the task round again. |
| Pause and restart | Pausing an agent mid-turn stopped it there; its messages waited until it was resumed. Restarting gave it a clean session on the same task and branch. |
| Merge detection | After a PR was merged on GitHub, the task moved to Done, the worker's worktree was cleaned up, and the lead reported back. |
| Spending caps | An agent over its total budget stopped and asked to have the budget raised. |
| Safety rules | Chained shell commands and `find -exec` were refused, and the agents carried on with allowed tools instead. |

---

## What's next

- [ ] **Session replay**: scrub a timeline and watch a finished session play back in the office, from `events.jsonl`.
- [ ] **Hosted demo**: the scripted team running entirely in the browser, with a link right here.
- [ ] **Docker sandboxes**: an optional runtime that runs each agent in its own container.
- [ ] **Reviewer agent**: an optional third role that reviews each PR before it reaches you.
- [ ] **More brains**: a Codex adapter, using the same runtime interface.

---

## About me

I'm **James William Hanzell**. I built Cubicle to explore how a team of AI agents can work like a real team, with a lead, clear tasks, their own branches and a human who has the final say, and to make that easy to see and fun to watch.

- GitHub: [@Eternal128](https://github.com/Eternal128)

Questions, ideas or bugs: please open an issue.

## License

[MIT](LICENSE) © 2026 James William Hanzell
