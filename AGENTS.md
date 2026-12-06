# Cubicle: Agent Rules

Cubicle is an AI dev team that checks its own work: agents plan, build, test and review changes to a repo, and you watch them in an office. It is built and maintained by James William Hanzell ([@Eternal128](https://github.com/Eternal128)).

Every coding agent working in this repo (Claude Code, Codex, Copilot, Cursor and others) follows this file. So do humans. `CLAUDE.md` only points here.

## Read first

| File | Read it for |
| --- | --- |
| `docs/plan.md` | What we build, how it works, the code structure, the phases |
| `docs/decisions/` | Why the big choices were made. Don't reverse one without writing a new ADR. |
| `docs/decisions/blog/` | The long story behind the hard decisions: what was tried, measured and ruled out |
| `src/shared/types.ts` | The contract between server and UI |

## Write up hard decisions

When a change needs research or real weighing of options (comparing approaches, measuring, reading how other tools do it, a first design that failed), write a post in `docs/decisions/blog/` as well as the ADR. It's a deep technical blog post in James's voice, first person: the problem, the options, the real code, the evidence, and what it costs. `docs/decisions/blog/README.md` has the format. Small, obvious choices don't need one.

## Git rules

These apply to every commit, branch, push and PR. No exceptions. `.githooks/` enforces them; `npm install` turns the hooks on.

| Rule | Detail |
| --- | --- |
| Branch names | Every branch is `feat/<feature-name>`, in lowercase kebab-case: `feat/stream-parser`, `feat/office-layout`. Fixes, docs and chores use the same prefix, named after what they touch. Never commit to `main` directly. |
| No AI co-author trailer | Never add a `Co-Authored-By:` trailer for Claude or any other AI tool. Before every push, check `git log origin/main..HEAD --format=%B` and amend any commit that has one. |
| No AI attribution in PRs | Never add "Generated with Claude Code" or a similar line to a PR title, body or comment. |
| Author | Commits use the repo owner's git identity. Never change `user.name` or `user.email`. |
| Commit messages | Imperative mood, subject under 72 characters: `Add stream-json parser`. Body says why, if it isn't obvious. |
| One PR, one idea | A PR does one thing and says how it was tested. |
| Never merge, never force-push `main` | The owner merges. |

## Architecture rules

The full picture is in `docs/plan.md` §3–4. The boundaries:

| Folder | May import | Must not import |
| --- | --- | --- |
| `src/shared/` | Nothing outside `shared/` (zod is allowed) | Node built-ins, DOM, React, server or web code |
| `src/web/` | `shared/`, React | Anything in `server/` |
| `src/server/core/` | `shared/`, the `runtime/types.ts` and `workspace/types.ts` ports | Any Node built-in, the MCP SDK, any adapter (the core also runs in the browser) |
| `src/server/runtime/*`, `workspace/*`, `mcp/`, `http/` | `core/`, `shared/`, their own port | Each other |
| `src/server/app.ts` | Everything | (It is the only place that wires adapters.) |
| `src/web/demo/` | `server/core/`, the scripted runtime and in-memory workspace | Anything that uses Node built-ins (this code runs in the browser for the hosted demo) |

- **State changes only go through `core/store.ts`.** Never mutate an `Agent` or `Task` anywhere else.
- **Task status changes only go through `core/tasks.ts`.** It's the state machine; don't bypass it.
- **Agents act only through MCP tools.** Never parse an agent's text to decide what it "meant".
- **Every external input is validated with zod**: REST bodies, MCP tool inputs, `.cubicle/config.json`, and each stream-json line.
- **New behaviour needs both adapters.** If you add a capability to a port, implement it in the real adapter and the demo adapter, or the demo breaks.

## Code conventions

| Area | Rule |
| --- | --- |
| Types | TypeScript `strict` and `noUncheckedIndexedAccess`. No `any`; use `unknown` and narrow it. |
| Functions | Prefer small pure functions. Put I/O at the edges (adapters), logic in the middle (core). |
| Errors | Tool and API errors are plain sentences the reader can act on: "Task task_ab12 is assigned to Linus". |
| Names | Files `kebab-case.ts`, React components `PascalCase.tsx`, no default exports except React pages. |
| Comments | Explain *why*, not *what*. Top-of-file comment for every module saying what it owns. |
| Dependencies | Few and boring. Name any new one and the reason in the PR. No UI kits, no state libraries. |
| UI | SVG and plain CSS with tokens from `styles/tokens.css`. Light theme is the default; dark must look as good. Keyboard and screen-reader accessible. |
| Text | Plain words, short sentences, in the UI and the docs. Readable by a beginner. |

## Tests

| Change | Needs |
| --- | --- |
| Pure function | A unit test in `test/unit/` |
| MCP tool | An integration test through a real MCP client |
| Orchestrator behaviour | A system test with the scripted runtime |
| Git behaviour | An integration test against a temp repo |
| Visible UI behaviour | Covered by the Playwright e2e or a new step in it |

Tests must be deterministic: no network, no real Claude Code, no sleeps on wall-clock time (inject the clock).

## Safety rules for Cubicle's own agents

These are product rules. Code that breaks them is a bug.

- Workers only ever write inside their own worktree under `.cubicle/desks/`.
- The lead gets read-only file tools.
- `open_pull_request` refuses a branch that isn't `feat/<slug>` (or the ticket branch the human named, [ADR 023](docs/decisions/023-tickets.md)) or a commit with an AI co-author line. A ticket's parts are folded in by Cubicle, never pushed on their own.
- There is no merge tool, and there never will be.
- Every agent has a per-turn and a total budget. At the cap it stops and raises an action item.
- Never put the contents of `.env` files or other secrets into a prompt.

## How to talk to the owner

- Lead with the answer or result. No preamble.
- Short sentences, plain words. A table for comparisons, a numbered list for steps.
- Say what you know and what you're guessing.
- Need a decision? Ask one question, with options, your recommendation first.

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | Server in demo mode on :4747 and the UI with hot reload on :5173 |
| `npm run build` | Builds the UI into `dist/web` and the server into `dist/server` |
| `npm run demo` | Runs the built app with the scripted team |
| `npm run build:demo` | Builds the hosted demo (static, team in the browser) into `dist/demo`; Vercel deploys this |
| `npx tsx src/server/cli.ts doctor` | Checks the machine and repo are ready for real agents |
| `npm run typecheck` | Type-checks server and web |
| `npm test` | Unit, integration and system tests |
| `npm run check:desk-walls` | Checks against the real Claude Code that agents' file tools can't leave their folder (costs about $0.03) |
