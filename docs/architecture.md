# How Cubicle works

The [README](../README.md) covers what Cubicle is and how to use it. This page is for people who want to know how it's built: the request flow, the agents' tools, the design decisions, the code layout, the safety model and the tests.

- [How a request flows](#how-a-request-flows)
- [Why it's built this way](#why-its-built-this-way)
- [Components](#components)
- [Safety](#safety)
- [Tests](#tests)

## How a request flows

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
| `create_task` | ✓ | | Write up a task **with its spec**: goal, acceptance criteria, edge cases, risk tier. Cubicle checks it before it can be assigned. With `issue`, its PR closes that GitHub issue (only one you handed over). |
| `edit_task` | ✓ | | Fix a task nobody has started yet |
| `drop_task` | ✓ | | Take a task nobody is on off the board (not started, or you closed its pull request), when you no longer want it |
| `assign_task` | ✓ | | Give a task to a free worker. Cubicle makes their branch and wakes them. |
| `get_my_task` | | ✓ | Read your task and branch |
| `update_task` | | ✓ | Say you've started, with a one-line note |
| `open_pull_request` | | ✓ | Hand over the build: evidence for every acceptance criterion and how it was tested. Cubicle checks it, adds the checklist to the PR, pushes and opens it. |
| `report_tests` | | | **QA only:** hand back a tested task, pass or fail. Cubicle checks QA touched only test files, runs your test command itself, and pushes QA's tests to the PR. |
| `submit_review` | | | **Reviewer and auditors only:** approve a task or request changes, with findings by severity. Cubicle checks the verdict matches the findings and that nothing was changed. |
| `reply_to_review` | | ✓ | Reply on the PR to the review feedback: what changed, and anything it disagreed with |
| `update_from_main` | | ✓ | Merge main into the task's branch, for a fix that landed after it branched. Builders can't run `git merge` themselves; conflicts are left in their files to resolve |
| `send_message` | ✓ | ✓ | Talk to a teammate, or to you |
| `ask_human` | ✓ | ✓ | Ask you a question and wait |

Each agent's drawer also has a **console**: run a command in that worker's desk (`git status`, `npm test`, `npm run dev`) and watch the output. Dev-server addresses become links.

Every input is checked with [zod](https://zod.dev). When something isn't allowed, the tool answers with a sentence the model can act on, like _"Ada is busy with task_3. Pick a free worker, or wait."_ The agent reads it and corrects itself.

## Why it's built this way

Every big choice came from asking _"what could go wrong?"_ Each one has a short write-up in [`docs/decisions/`](decisions/).

| Problem | What could go wrong | What Cubicle does |
| --- | --- | --- |
| **Agents trip over each other** | Two agents edit the same files and wreck each other's work, or yours | Each worker gets its own **git worktree** on its own branch. Your checkout is never touched. ([ADR 001](decisions/001-git-worktrees.md)) |
| **Guessing what the AI meant** | Parsing chat text for "I'm done" breaks the moment the model words it differently | Agents act through **typed, validated MCP tools**. ([ADR 002](decisions/002-agents-act-through-mcp.md)) |
| **A demo that costs money** | Nobody tries a tool that needs an API key and a credit card | The core talks to two small interfaces, so a **scripted team** can stand in for Claude Code and an **in-memory repo** for git. Same engine, zero cost. ([ADR 003](decisions/003-ports-and-adapters.md)) |
| **Reinventing a coding agent** | Building file tools, a shell and permissions from scratch is a whole project | Cubicle **drives Claude Code headless** and resumes each agent's session. ([ADR 004](decisions/004-headless-claude-code.md)) |
| **Agents burning money while idle** | Polling loops ("anything for me?") cost tokens all day | Turns are **event-driven**: an idle agent costs nothing. ([ADR 005](decisions/005-event-driven-turns.md)) |
| **A laggy office** | The UI falls out of sync with the team | One store, **one typed event per change**, streamed over Server-Sent Events. ([ADR 006](decisions/006-server-sent-events.md)) |
| **Unreviewed code shipping** | An agent merges its own work | **There is no merge tool.** Pushing is only possible through `open_pull_request`. You merge. ([ADR 007](decisions/007-never-merge.md)) |
| **A heavy, untestable UI** | A game engine for an office view is overkill and hard to test | **Pixel art drawn as SVG**, with pure, unit-tested layout, walking routes and sprites. ([ADR 008](decisions/008-svg-office.md)) |
| **Review comments nobody acts on** | The human fixes every nit, or re-explains it as a new task | **Feedback goes back to the agent who wrote the code**, who fixes it, replies and updates the same PR. Its replies carry a hidden marker so they never loop. ([ADR 009](decisions/009-review-comment-loop.md)) |

## Components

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

([ADR 012](decisions/012-checked-handoffs.md))

**One store.** All state lives in `core/store.ts`. Every change becomes a typed event, sent to the browser and appended to `.cubicle/events.jsonl`. 

### The office

The office is pure fun, but it's built carefully:

- **`layout.ts`** places rooms and desks for any team size, from 1 to 8 workers.
- **`paths.ts`** defines the corridors and aisles, and routes every walk along them. A test checks that **no walk between any two places ever crosses a wall**, for every team size.
- **`choreography.ts`** decides who walks where from each state change: the lead to the whiteboard for a new task, a builder to a checker's room with a finished build, free builders to the lounge.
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
    ├── architecture.md  How it all fits together
    ├── plan.md          The plan: goals, design, phases
    └── decisions/       Why each big choice was made
```

## Safety

The full picture, with what leaves your machine and the residual risks, is in the [threat model](threat-model.md).

| Risk | Guard |
| --- | --- |
| An agent edits your own checkout | Workers only work in `.cubicle/desks/<name>`. The lead can read the repo but can't edit it. |
| A command (or a script it starts) reaches outside its desk | Every command runs in **Claude Code's sandbox**: writes only in the agent's desk, no reading of key folders, the network only to allowed websites. It fails closed. See [ADR 020](decisions/020-sandboxed-commands.md). |
| A key ends up in a pushed branch | Before any push, Cubicle scans every commit on the branch for private keys and API tokens, and refuses. |
| An agent runs something dangerous | Each role has a **tool allow-list**. `git push`, `git merge`, `gh pr merge` and `rm -rf` are always denied, and chained shell commands need approval, so they're refused. |
| Another program acting as an agent | Each agent's tool endpoint needs a secret that's new every run (an agent still in a turn from before a restart keeps its own until the next start), handed to Claude Code in a private file, never on the command line. |
| An agent leaking your shell's secrets | Agents get your shell's environment minus anything that looks secret (tokens, keys, passwords, URLs with a password). Claude Code's own variables (`CLAUDE_*`, `ANTHROPIC_*`) are kept. You choose what else to give them (`env`, `passEnv`). |
| Runaway cost | A spending cap per turn and per agent. At the cap the agent stops and raises a question. |
| Bad branches or AI-attributed commits | `open_pull_request` refuses any branch that isn't `feat/<name>`, and any commit with an AI co-author line. |
| Merging unreviewed code | There is no merge tool. You merge. |
| A web page poking at Cubicle | The server only listens on `127.0.0.1` and rejects requests from other hosts, and from any page but its own (another localhost port counts as another page). |

## Tests

```bash
npm test          # unit, integration and system tests (about 350; a minute or so)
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
