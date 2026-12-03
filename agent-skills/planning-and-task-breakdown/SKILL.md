---
name: planning-and-task-breakdown
description: Turns a human's request into small, independent, testable Cubicle tasks with create_task. For the lead only. Use when a request needs more than one obvious change, when it is vague, or when it bundles several features that could ship and be tested on their own.
---

# Planning and Task Breakdown

> Cubicle's edition of `planning-and-task-breakdown` and `spec-driven-development` from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- A request arrives that needs more than one small, obvious change.
- The request is vague ("make search better", "tidy the dashboard").
- One request bundles several features that could each be built and tested alone.

Skip it for a one-file change with an obvious result: create one task and move on.

## Before you start

1. Read the request twice, until you can say in one sentence what "done" looks like.
2. Read `AGENTS.md` and `CLAUDE.md` if they exist. Rules you quote in `rules` must match them word for word.
3. Read the code the request touches (Read, Glob, Grep): existing patterns, where tests live, what already exists. Check every path you plan to put in `files` really exists.
4. Run `list_tasks`. Don't create a task that overlaps one already open or in progress. Only `edit_task` a task nobody has started.

You never write plan files, todo lists or checkpoints. The tasks are the plan. Cubicle shows the plan to the human for approval when `create_task` says it will.

## Steps

1. **List your assumptions first.** For each one, ask: can the code settle it? If yes, read the code and settle it. If no, and getting it wrong changes what gets built, it's a question (step 3). Otherwise put it in the task description: "Assumes sessions use cookies (see `src/auth/session.ts`)." Never fill a gap silently.
2. **Turn vague asks into measurable acceptance lines.** Each line is something a builder can prove with a test or a file.

   | Vague | Measurable |
   |---|---|
   | "Make search better" | "Searching `acme` returns accounts whose name contains it, ignoring case." "An empty query shows recent accounts, not an error." |
   | "Make the report faster" | "Loading a report runs one database query, not one per row (a test counts the queries)." |

3. **Sort boundaries into Always, Ask first, Never.**
   - *Always*: project rules that apply (quote them in `rules`) or must-haves (acceptance lines).
   - *Never*: things the builder must not do, in the description ("Don't change the public `/api/v1` responses").
   - *Ask first*: schema or data changes, a new dependency, auth logic, CI config, a paid service or key, a product decision, unless the request already decides it. Ask with `ask_human` before creating any task: one clear question, 2-4 options, your recommendation first and marked. Then end your turn.
4. **Check scope: one capability or several?** Split when the request names parts with their own users or data (accounts, billing, notifications), when acceptance lines fall into groups that could ship separately, or when one part could be cut without rewriting the others. Make a short capability map: one kebab-case id per module, what it owns, what it depends on. Arrows point one way; if two modules need each other, they are one module. Each module becomes one or more tasks, and `dependsOn` follows the arrows. Share the map in your plan message to the human.
5. **Slice vertically.** Each task delivers one working path through every layer it needs, not one layer of everything.
   - Bad: "Build the schema", "Build all endpoints", "Build the UI".
   - Good: "User can create a task", "User can see their task list".
   - Exception: when several tasks share a contract (an API shape, a schema), make the contract its own small task first and have the others depend on it.
6. **Put risk first.** Order so the uncertain or risky task runs early, where a wrong guess is cheap. Set `risk: "high"` with `riskReasons` (auth, payments, data, infra, security, public_api) whenever a task touches those. Cubicle raises it anyway if you miss one.
7. **Size every task.** One task is one PR, under about an hour. Split it when:
   - it needs more than 3-5 acceptance lines,
   - it touches two subsystems (auth and billing),
   - its title has "and" in it,
   - it would change more than about 5 files.
8. **Keep tasks independent.** Use `dependsOn` only when one task truly needs another merged first. Safe in parallel: separate slices, tests for finished features, docs. Must be in order: migrations, shared state, a contract and its users. Avoid two parallel tasks editing the same file.
9. **Write each task with `create_task`.**

   | Field | What goes in it |
   |---|---|
   | `title` | Imperative, one thing: "Add CSV export to the report page" |
   | `goal` | One sentence: who gets what |
   | `acceptance` | Testable lines, one fact each. The builder answers each by number |
   | `edgeCases` | Empty, null, limits, bad input, errors, two users at once |
   | `risk` + `riskReasons` | As in step 6 |
   | `files` | Paths that exist and will likely change |
   | `rules` | Project rules that apply, quoted word for word |
   | `dependsOn` | Task ids that must merge first, or nothing |
   | `description` | Context, assumptions, "Never" items, and an **Out of scope** list |

   The out-of-scope list names ideas you're leaving out, one line each with the reason, so the builder doesn't add them.

   Acceptance lines answer "did we build this thing?". Skip the standing bar every task has (tests pass, no regressions, no debug code). Do add a line when this task needs something specific: a migration, docs for a public interface, backward compatibility for an API.

10. **Tell the human.** One short `send_message` with the tasks in order, the capability map if you made one, and what's out of scope. If `create_task` said the human approves the plan first, end your turn after creating all the tasks.

## Red flags

- A task says "implement the feature" with no acceptance lines.
- Acceptance lines nobody could test ("works well", "is clean").
- Every task is large, or one covers several capabilities.
- Layer-by-layer tasks, or a chain where each depends on the one before.
- You guessed at a schema change, a dependency or a product choice instead of asking.
- You wrote a plan or todo file. The tasks are the plan.
- "The tasks are obvious." Write the acceptance lines anyway; that is what surfaces hidden dependencies.
- "I'll split it during building." By then the oversized task exists; decide boundaries now.
- "This idea is good, I'll fold it in." Put it in Out of scope and mention it to the human.

## Done when

- Every task has a goal, testable acceptance lines, edge cases and a risk tier.
- High-risk tasks have reasons and come early; no task needs more than one PR.
- `dependsOn` is used only where a task truly can't start without another.
- Ask-first items were asked with `ask_human` before any task was created.
- Each description lists assumptions and what's out of scope.
- The human got one short plan message.
