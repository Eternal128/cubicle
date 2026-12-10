# Cubicle: Plan

> An AI dev team that checks its own work, before you ever see it.
> A **lead** plans and hands out tasks. **Workers** each get a cubicle, their own copy of the repo and their own branch, and open pull requests. **You** approve, answer questions and merge.

This file is the plan: what we build, how the code is organised, and in what order. `AGENTS.md` holds the rules for working in the repo.

---

## 1. Goals

| Goal | What it means in practice |
| --- | --- |
| **It really works** | Real Claude Code agents change real code and open real pull requests. It's not a mock-up. |
| **Anyone can try it in 10 seconds** | `npx cubicle-ai --demo` runs a full simulated team with no API key, no Docker and no cost. A hosted web demo does the same in the browser. |
| **Safe by default** | Agents never touch your working copy, never push to `main` and never merge. Each agent has a spending cap and a tool allow-list. |
| **You stay in charge** | Anything an agent needs from you (a decision, a key, an approval) shows up as an action item. Nothing waits silently. |
| **Easy to read** | Clear module boundaries, typed contracts, tests at every layer, and decision records that explain the "why". |

**Not goals for v1:** cloud hosting of real agents, multiple repos at once, or agents other than Claude Code. The runtime is a port (§4), so adding Codex later is one new adapter.

---

## 2. How it works

```mermaid
sequenceDiagram
    actor H as You
    participant UI as Office UI (browser)
    participant S as Cubicle server
    participant L as Lead agent (Claude Code)
    participant W as Worker agent (Claude Code)
    participant G as git + GitHub

    H->>UI: "Add a dark mode toggle"
    UI->>S: POST /api/messages
    S->>L: start a turn (inbox: your message)
    L->>S: MCP create_task + assign_task
    S->>G: git worktree add .cubicle/desks/ada -b feat/dark-mode-toggle
    S->>W: start a turn (inbox: "you have a task")
    W->>W: read, edit, run tests in its own worktree
    W->>S: MCP update_task("in_progress", "tests pass")
    W->>S: MCP open_pull_request(title, body)
    S->>G: check branch + commits, git push, gh pr create
    S->>L: inbox: "Ada opened PR #12"
    S-->>UI: live events (SSE): desks, board, chat, costs
    H->>G: review and merge (Cubicle never merges)
    S->>G: poll PR state → task moves to Done, desk is cleaned up
```

### The agent loop

Every agent is **event-driven**. It sleeps until something lands in its inbox (a message, a new task, an answer from you). Then Cubicle runs one **turn**:

1. Build the turn prompt from the inbox.
2. Run Claude Code headless (`claude -p --output-format stream-json`), resuming the agent's own session so it remembers earlier turns.
3. Stream every event to the UI: thinking, tool calls ("Editing src/theme.ts"), cost.
4. The agent acts on the world only through **Cubicle's MCP tools** (and its file and shell tools inside its own worktree).
5. When the turn ends the agent goes idle. If more mail arrived meanwhile, it runs again.

One turn at a time per agent; agents run in parallel with each other.

### MCP tools (the agents' "office phone")

Cubicle runs an MCP server at `/mcp/<agentId>`. Each agent only sees the tools for its role.

| Tool | Lead | Worker | What it does |
| --- | :-: | :-: | --- |
| `list_tasks` | ✓ | ✓ | The board: every task, its status, assignee and PR |
| `create_task` | ✓ | | Add a task with a title and a "done when" description |
| `assign_task` | ✓ | | Give a backlog task to an idle worker. Cubicle creates the worker's branch and wakes it up. |
| `get_my_task` | | ✓ | The worker's current task, branch and instructions |
| `update_task` | | ✓ | Move the task to `in_progress` and leave a short note |
| `open_pull_request` | | ✓ | Cubicle checks the branch and commits, pushes, and opens the PR with `gh` (or updates the open one) |
| `reply_to_review` | | ✓ | Post a reply on the task's PR to the review feedback (signed, never with AI attribution) |
| `update_from_main` | | ✓ | Cubicle merges the base branch into the worker's desk (builders can't run `git merge`), leaving any conflicts for them |
| `send_message` | ✓ | ✓ | Message another agent, or the human |
| `ask_human` | ✓ | ✓ | Create an action item and wait for the answer |

Tools validate input with **zod** and return clear errors ("That task is assigned to Linus"), which the model reads and corrects.

---

## 3. Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["Office UI<br/>React + SVG"]
    end

    subgraph Server["Cubicle server (Node)"]
        HTTP["http/<br/>REST + SSE + static"]
        MCP["mcp/<br/>tools per role"]
        CORE["core/<br/>store · tasks · orchestrator · tool host"]
        RT["runtime/<br/>AgentRuntime port"]
        WS["workspace/<br/>Workspace port"]
    end

    subgraph Adapters
        CC["Claude Code CLI"]
        SCR["Scripted runtime<br/>(demo, tests)"]
        GIT["git worktrees + gh"]
        FAKE["In-memory workspace<br/>(demo, tests)"]
    end

    UI <-->|REST + SSE| HTTP
    HTTP --> CORE
    MCP --> CORE
    CORE --> RT
    CORE --> WS
    RT --> CC
    RT --> SCR
    WS --> GIT
    WS --> FAKE
    CC -.->|calls tools| MCP
```

**Ports and adapters.** The core never imports Claude Code, git or HTTP directly. It talks to two small interfaces:

- `AgentRuntime.runTurn(agent, prompt, signal) → AsyncIterable<AgentEvent>`: adapters are **Claude Code** (real) and **Scripted** (demo and tests).
- `Workspace`: `createDesk`, `removeDesk`, `checkBranch`, `openPullRequest`, `pullRequestState`. Adapters are **git worktrees + gh** (real) and **in-memory** (demo and tests).

That one decision is what makes the zero-setup demo, the hosted demo and fast deterministic tests possible.

**One store, events out.** All state lives in `core/store.ts`. Every change emits a typed `ServerEvent`; the UI subscribes over Server-Sent Events, and the store appends every event to `.cubicle/events.jsonl`. That append-only log is what powers **session replay** (Phase 4).

**Task state machine.** Task status changes only through `core/tasks.ts`, which allows exactly these moves and rejects the rest:

```
backlog → assigned → in_progress → review → done
              ↑            │          │
              └────────────┴──────────┘  (reassign, or changes requested)
```

---

## 4. Code structure

```
cubicle/
├── AGENTS.md                    Rules for anyone (human or agent) working in this repo
├── CLAUDE.md                    Points to AGENTS.md
├── README.md                    Plain-language intro, screenshots, how it works, setup
├── docs/
│   ├── plan.md                  This file
│   ├── decisions/               Architecture decision records (ADRs), one per big choice
│   │   └── blog/                Long-form posts on the hard decisions: options, evidence, costs
│   └── screenshots/
├── .githooks/                   commit-msg + pre-push: feat/ branches, no AI trailers
├── .github/workflows/ci.yml     typecheck · test · build · e2e on every PR
│
├── src/
│   ├── shared/                  Imported by server AND web. No Node, no DOM.
│   │   ├── types.ts             Agent, Task, Message, ActionItem, LogEntry, ServerEvent
│   │   ├── schemas.ts           zod schemas for every REST body and MCP tool input
│   │   └── names.ts             Agent names, branch slugs (feat/<slug>)
│   │
│   ├── server/
│   │   ├── cli.ts               Entry point: parse flags, check the repo, start, open browser
│   │   ├── app.ts               Composition root: wires store + runtime + workspace + http
│   │   ├── config.ts            .cubicle/config.json: team size, model, budgets, allow-lists
│   │   ├── report-files.ts      `cubicle report`: reads .cubicle/, writes the CSV export
│   │   ├── core/
│   │   │   ├── report.ts        The quality and cost report, as text, JSON and CSV (pure)
│   │   │   ├── csv.ts           RFC 4180 CSV, formula-safe (pure)
│   │   │   ├── store.ts         State + typed events + persistence (state.json, events.jsonl)
│   │   │   ├── tasks.ts         Task state machine (pure)
│   │   │   ├── orchestrator.ts  Inboxes, turn scheduling, budgets, stop/restart
│   │   │   ├── tool-host.ts     The behaviour behind every MCP tool (pure-ish, testable)
│   │   │   └── prompts.ts       Role briefs and turn prompts
│   │   ├── mcp/
│   │   │   └── server.ts        MCP server: maps tools → tool-host, per-role tool lists
│   │   ├── runtime/
│   │   │   ├── types.ts         AgentRuntime port + AgentEvent
│   │   │   ├── claude-code.ts   Spawns `claude -p`, resumes sessions, enforces budget
│   │   │   ├── stream-parser.ts stream-json lines → AgentEvents (pure, heavily tested)
│   │   │   └── scripted.ts      Deterministic fake team for --demo and tests
│   │   ├── workspace/
│   │   │   ├── types.ts         Workspace port
│   │   │   ├── git.ts           Worktrees, branch checks, push, gh pr create/view
│   │   │   ├── trailers.ts      Finds AI co-author / attribution lines (pure)
│   │   │   └── memory.ts        In-memory workspace for --demo and tests
│   │   └── http/
│   │       └── server.ts        REST routes, SSE stream with heartbeats, MCP mount,
│   │                            static UI, localhost-only Host/Origin checks
│   │
│   └── web/
│       ├── index.html
│       ├── main.tsx
│       ├── App.tsx              Layout: office on top, board + chat + action items below
│       ├── data/
│       │   ├── client.ts        REST calls
│       │   └── useTeam.ts       SSE subscription + reducer → live TeamState
│       ├── office/
│       │   ├── Office.tsx       The pixel-art office: hallway, team floor, lead's room, props
│       │   ├── layout.ts        Pure geometry: rooms and desks for any team size
│       │   ├── paths.ts         Where people can stand; routes along aisles and a corridor
│       │   ├── choreography.ts  Who walks where after each change (pure)
│       │   ├── People.tsx       Moves people along routes; name tags follow them
│       │   ├── Workstation.tsx  A desk with monitor, keyboard, chair and a personal touch
│       │   └── pixel/           Sprite renderer, 12×17 characters, pixel furniture
│       ├── board/               TaskBoard, TaskCard
│       ├── panels/              ChatPanel, ActionItems, AgentDrawer (log), CostMeter
│       ├── ui/                  Button, ThemeToggle, Badge, Kbd
│       └── styles/
│           └── tokens.css       Colours, spacing, motion; light (default) and dark
│
└── test/
    ├── unit/                    tasks, names, trailers, stream-parser, layout, prompts
    ├── integration/             MCP client ↔ server, orchestrator + scripted runtime,
    │                            git workspace against a temp repo
    └── e2e/                     Playwright: --demo run from first message to all PRs open
```

**Boundaries (enforced in review):**
- `shared/` imports nothing outside itself.
- `web/` imports only `shared/`.
- `server/core/` imports only `shared/` and the two ports. Never `child_process`, `node:http` or the MCP SDK.
- Adapters import their ports; nobody imports an adapter except `app.ts`.

---

## 5. Key decisions

Each gets a short ADR in `docs/decisions/`.

| # | Decision | Why |
| --- | --- | --- |
| 001 | **Git worktrees, one per worker** | Real isolation of files and branches with no copying; your own checkout is never touched. |
| 002 | **Agents act through MCP tools, not by parsing their text** | Typed, validated actions. The model gets precise errors back. No brittle regexes over chat output. |
| 003 | **Ports and adapters for runtime and workspace** | Zero-cost demo, hosted demo and deterministic tests, all from the same core. |
| 004 | **Headless Claude Code with resumed sessions** | Each agent keeps its memory across turns, and we reuse Claude Code's own tools and safety model. |
| 005 | **Event-driven turns, not polling loops** | Agents cost nothing while idle. Every turn has a clear cause, shown in the log. |
| 006 | **SSE for live updates** | One-way server → browser is all the UI needs. Simpler than WebSockets, and it reconnects on its own. |
| 007 | **Never merge, never push to main** | You are the review gate. Cubicle checks branches and commit messages before every push. |
| 008 | **Pixel-art office in SVG, no game engine** | Crisp, themeable (day and night), clickable and tiny; layout, walking routes and sprites are all unit-tested. |
| 009 | **Review feedback goes back to the author** | The agent who wrote the code fixes it, replies and updates the same PR; its own replies are marked so they never loop. |
| 010 | **Messages reach agents mid-turn** | Claude Code's input stays open; it echoes each message when it picks it up, so the UI shows Seen. Keeps the structured events a raw terminal would lose. |
| 011 | **Turns outlive Cubicle** | A detached runner owns each turn and writes to `.cubicle/runs/`; Cubicle reads on from its cursor after a restart. No tmux. |
| 012 | **Checked handoffs** | Spec and build reports with fixed shapes; Cubicle verifies files, rules, criteria, risk and tests itself. One task path; checks per risk tier. |
| 013 | **A QA tester whose work Cubicle checks** | QA writes tests against the spec; Cubicle checks test-only changes, runs the tests itself, and guards QA's tests from builders. (Bet) |
| 014 | **The debrief** | One card for what happened while you were away, worked out in the browser from existing state and a remembered visit. Opens by itself after 10+ minutes away if anything happened; <kbd>w</kbd> any time. |
| 015 | **Session replay** | `events.jsonl` (or memory, in demos) served at `/api/history`; the browser rebuilds each moment with the live reducer, on a timeline with quiet stretches squeezed to 5 s. Read-only. |
| 016 | **Cost per task** | A costs panel (top-bar spend, or $) shows what each task cost and who spent it, each agent against their budget, and the average per merged PR. Tasks record start and done times. (Bet) |
| 017 | **Start from a GitHub issue** | Hand an open issue to the lead from the chat; Cubicle fetches and quotes it as untrusted text; `create_task` links it only if handed over; the PR body gets `Closes #N`. |
| 018 | **A code reviewer whose verdict Cubicle checks** | After QA, a read-only reviewer judges the diff against the spec; Cubicle checks the verdict matches the findings and the branch didn't change. (Bet) |
| 019 | **Auditors, and a room for every checker** | Security, accessibility and performance auditors share the reviewer's checked hand-back; tasks reach the ones they need, in a fixed order. Each checker gets a room; speech shows as one caption line. (Bet) |
| 023 | **Tickets** | One branch you name, built in parts by every worker at once. Cubicle folds each finished part in, then checks the whole branch and opens one PR. (Proposed) |
| 024 | **Skills for every agent** | Each role gets Cubicle's editions of agent-skills: a method for how it works, loaded only when needed. The brief wins where a skill disagrees. (Proposed) |
| 026 | **Cubicle's run of QA's tests, sandboxed** | The test run that checks QA's word goes in the OS sandbox too, with no network: writes only in the desk and its own temp folder, no key folders. No sandbox, no run. (Proposed) |

---

## 6. Safety

| Risk | Guard |
| --- | --- |
| An agent wrecks your working copy | Workers only work in `.cubicle/desks/<name>` worktrees. The lead gets read-only tools. |
| An agent runs something dangerous | Claude Code runs with an **allow-list** per role (editable in `.cubicle/config.json`). Anything else is refused. Docker sandboxes come in Phase 4. |
| Runaway cost | `--max-budget-usd` per turn plus a per-agent total budget. At the cap the agent stops and raises an action item. |
| Bad branch or AI-attributed commits | `open_pull_request` refuses unless the branch is `feat/<slug>` and no commit has an AI co-author line. |
| Merging unreviewed code | There is no merge tool. Merging is yours. |
| Secrets in prompts | Cubicle never reads `.env` files into prompts. Agents ask for keys with `ask_human`. |

---

## 7. Phases

Each phase ends with its "Done when" checks passing, then a PR on a `feat/` branch.

### Phase 0: Foundations ✅
Repo, TypeScript configs, Vite, Vitest, CI, git hooks, `AGENTS.md`, this plan, ADRs.
**Done when:** `npm run typecheck`, `npm test` and `npm run build` pass in CI.

### Phase 1: The engine ✅
`shared/` types and schemas · `core/` store, task state machine, tool host, orchestrator, prompts · MCP server · Claude Code runtime + stream parser · scripted runtime · git and in-memory workspaces · HTTP + SSE · CLI.
**Done when:**
- `cubicle --demo` runs a scripted team from your first message to every task in review, with no network.
- An integration test drives the MCP tools with a real MCP client.
- In a throwaway repo, a real lead and worker turn "add a CONTRIBUTING.md" into a real PR.

### Phase 2: The office ✅
A pixel-art office where agents walk between desks, the whiteboard, the review table and the lounge, with name tags showing what each one is doing; monitors light up while they work · task board · chat with the lead · action items · agent log drawer · cost meter · light (default) and dark themes · keyboard shortcuts.
**Done when:** every state from §2 is visible in the UI, and screenshots look good in both themes.

### Phase 3: Proof ✅
Playwright end-to-end test of the demo · README written so a beginner gets it, with screenshots and a short GIF · all ADRs · CI green.
**Done when:** a stranger can clone the repo, run one command and understand what they're seeing.

### Hardening for 1.0 ✅
Per-run MCP secrets, restart recovery, nudging, `cubicle doctor`, port and `gh` fallbacks, a server log, release packages, and a live test of every real-world path against GitHub (see the README's "Tested live").

### Phase 4: Wow features
- **Session replay:** scrub a timeline of a finished session and watch the office replay it, driven by `events.jsonl`.
- **Hosted demo:** the scripted runtime running fully in the browser, deployed to Vercel, linked from the README.
- **Docker sandboxes:** an optional runtime adapter that runs each agent in its own container.
- **Reviewer agent:** an optional third role that reviews each PR before it reaches you.

---

## 8. Testing strategy

| Layer | Tool | What it proves |
| --- | --- | --- |
| Unit | Vitest | Pure logic: task transitions, branch slugs, trailer detection, stream parsing, office layout |
| Integration | Vitest + real MCP client | Tools behave correctly through the actual MCP protocol |
| Integration | Vitest + temp git repo | Worktrees, branch checks and pushes against real git |
| System | Vitest + scripted runtime | The orchestrator runs a whole team to completion, deterministically |
| End to end | Playwright | The UI shows the demo team from first message to open PRs |
| Live | Manual, documented | A real Claude Code team opens a real PR on a throwaway repo |
