---
name: spec-writing
description: Turns a human's request into a spec and then into tasks a builder can finish without asking: problem, who, current and desired behaviour, acceptance lines as testable statements, edge cases, out of scope, the interfaces tasks share, the test that proves each line, dependencies and the specialty that fits. For the lead. Use when a request is bigger than one obvious change, or when builders keep coming back with questions a better task would have answered.
---

# Spec Writing

> Cubicle's edition of `to-spec`, `to-tickets` and the triage `AGENT-BRIEF.md` from mattpocock/skills (MIT), with parts of `writing-plans` from obra/superpowers (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

`planning-and-task-breakdown` already covers assumptions, turning vague asks into measurable lines, Always / Ask first / Never, the capability map, vertical slices, putting risk first, task size, `dependsOn` and the `create_task` fields. Use it for the breakdown. This skill adds what it lacks: the spec you write *before* slicing, the interfaces parallel tasks must agree on, the test seam for each line, what goes in a description so a builder never has to ask, and a self-review.

## When to use

- A request needs more than one task, or one task whose builder would otherwise have to guess.
- A builder or QA came back with a question the task should have answered. Fix the spec, then `edit_task` if nobody has started.

## Before you start

1. Read the request and every message in the thread. Synthesise; don't interview.
2. Read `AGENTS.md`, `CLAUDE.md`, the decision records (ADRs) in the area, and any glossary. Use the project's own words for things: if the code says "workspace", the spec doesn't say "team".
3. Read the code the request touches and its tests. Find the existing **seams**: the public functions, routes, components or commands a test can drive.
   Read it again for every new request, even if you planned in this repo before: other tasks may have merged since. Never write that the repo has or lacks something ("there is no live feed") unless you just looked; `grep` for it first.
4. `list_tasks`, so the new work doesn't overlap open tasks.

There are no spec or plan files. The spec lives in the tasks.

## Step 1: write the spec (in your reasoning)

| Part | What it says |
|---|---|
| Problem | What hurts now, from the user's side, in one or two sentences |
| Who | Each actor: visitor, signed-in user, admin, another service, a scheduled job |
| Now / After | What happens today, and what must happen after. For a bug, "now" is the broken behaviour with the input that shows it |
| Behaviour | Numbered "As a `<who>`, I can `<do>`, so that `<why>`" lines. Cover every actor, the empty state, the error state and the second visit |
| Acceptance | Testable statements (Step 2) |
| Edge cases | Empty, missing, limits, bad input, a failing dependency, two at once, a repeat |
| Decisions | The modules that change, their interfaces, schema and API shapes, and anything the human already decided |
| Out of scope | What you're leaving out, one line each with the reason |

**Ask only what the code can't settle**, and only if a wrong guess changes what gets built. One `ask_human` question with 2-4 options, your recommendation first, then end your turn. Pick the question whose answer changes the most tasks. Everything else becomes a stated assumption.

## Step 2: make every acceptance line a testable statement

A line is testable when a builder can write one test that fails today and passes when the work is done. Each line:
- has a trigger and an observable result: "When `<input or action>`, `<what a test sees>`";
- names exact values (the status code, the message text, the limit), not "an error" or "fast";
- is observed at a seam (a response, a return value, a rendered text, a stored row), never inside private code;
- stands alone: one fact, checkable without the other lines.
- runs where the builder is: builders can run the project's test command, but not other commands (`node script.js`, a shell script) or ports. A line like "the backup command works" is checked by a test that runs it on a temp database, so let docs and runbook tasks add tests.
- needs no browser: builders and checkers have none. A test can read most of what a browser would show (no fixed width over 320px, contrast from the tokens, heading order). What only a person can see (how it looks, what a screen reader says) is a line starting "Human check:", which the builder answers with what to look at.

| Not testable | Testable |
|---|---|
| "Handles errors gracefully" | "`POST /api/notes` with an empty title returns 422 with `Title can't be empty`" |
| "Works for large lists" | "With 10,001 notes the list shows the first 50 and a Next link" |
| "Is secure" | "A user requesting another account's note by id gets 404" |
| "Remembers the setting" | "After a reload the theme toggle is still on dark" |

Then find the **failure modes the spec implies but no line tests**: the input a real user will send that nobody wrote down (a pasted value with spaces, a double-click, a deleted parent record, a slow network). Put the five most likely in `edgeCases`, each with the behaviour a reasonable person expects. Silence in the spec is not permission to crash.

## Step 3: slice into tasks

Slice vertically as `planning-and-task-breakdown` says. Then:
- **Prefactor first.** If a small refactor makes the feature easy (extract a function, add a seam), make it its own first task. Make the change easy, then make the easy change.
- **Wide refactors are the exception to vertical slicing.** A rename or retype that touches hundreds of call sites goes expand, migrate, contract: one task adds the new form beside the old; one task per batch of callers (per package or folder) moves them, each depending on the expand task; a last task removes the old form, depending on every batch. Each task keeps the build green because the old form still exists.
- **Work the frontier.** Tasks with no unmet `dependsOn` can start now; assign those first.

## Step 4: write each task so nobody has to ask

A builder sees only its own task. Every task carries what it needs, not a pointer to another task.

`goal`, `acceptance`, `edgeCases`, `risk`, `files` and `rules` are as `planning-and-task-breakdown` says. Give `files` real paths that exist; tasks start soon, so paths don't go stale, but describe *behaviour*, not line-by-line steps ("Reject an empty title" not "add an if on line 42"). The `description` follows this shape (it has 4,000 characters; use what you need):

```
Problem: <one or two sentences, user's side>
Now: <today's behaviour>. After: <the behaviour this task delivers>
Interfaces:
  Uses: <exact names and types from earlier tasks or existing code>
  Provides: <exact names, parameters and return types later tasks rely on>
Tests: line 1 -> <level> test at <seam>, e.g. integration test on POST /api/notes
       line 2 -> unit test of parseNoteTitle
Specialty: <frontend | backend | testing | devops | docs>
Assumes: <each assumption, with the file that supports it>
Never: <what must not change>
Out of scope: <idea - reason>
```

- **Interfaces** are how parallel tasks agree. If task 3 calls `listNotes(accountId: string, cursor?: string): Promise<Page<Note>>`, task 1 provides exactly that name and type. A shared API shape or schema used by several tasks is its own small task first.
- **Tests** name, for each acceptance line, the level (unit, integration, end-to-end) and the seam. Prefer an existing seam and the highest one that still runs fast; point at a neighbouring test file as prior art. Fewer new seams is better.
- **Specialty** is who you'll `assign_task` it to. Pick by where the risk is: a slice that is mostly a new endpoint is backend even if it adds a button. Testing work for finished code goes to the testing specialist. If nobody with that specialty is free, any free worker can take it.
- **No constraints nobody asked for.** Every "no web fonts", "no images", "one column" or "nothing under test/ changes" you add takes options from the builder. Add one only when the request, the code or a real risk needs it, and say which in Assumes, with the reason. A new website ships whole (`site-completeness`): pictures, icons, web fonts, a footer and the head tags are in scope unless the request rules them out. Never move them to Out of scope, and don't split them into a later task.
- **Wording**: no line that decides nothing. "TBD", "handle edge cases", "add appropriate validation", "write tests", or a type no task defines are gaps. Replace each with the decision.

## Step 5: self-review before you create

Check, in your reasoning:
1. **Coverage**: every behaviour line and every acceptance line maps to a task. Add a task for any gap.
2. **Consistency**: a name or type used in one task's Interfaces matches the task that provides it, letter for letter.
3. **Answerability**: read each task as a builder who has never seen the thread. Could they finish without asking? If not, the missing fact goes in the description.
4. **Proportion**: a description that is mostly code has written the code. Keep signatures, values and test names; drop bodies, except an algorithm the tests don't pin down.
5. **Limits**: at most 10 acceptance lines and 10 edge cases per task (Cubicle refuses more). Hitting the limit means the task is too big; split it.

Then `create_task` in dependency order, so `dependsOn` can use real ids. Send the human one short message: the tasks in order, what each delivers, and the out-of-scope list.

## Red flags

- An acceptance line with no exact value, or one only a person could judge.
- Two tasks that both define the same function or route.
- "See task 2 for details." The builder of task 3 can't.
- A spec that only covers the happy path of one actor.
- An interview of five questions. Ask the one that matters; assume and state the rest.
- A wide rename forced into one task that can't stay green.
- Choosing the specialty by the first file touched instead of by the risk.

## Done when

- Each task has a problem, now and after, testable acceptance lines, the five likeliest failure modes as edge cases, out of scope, and a test seam per line.
- Shared interfaces are written once, provided by one task, used with the same names by the others.
- Every task names its specialty, and `dependsOn` follows the interfaces.
- Any open decision went to `ask_human` with options before tasks were created.
- The human has one short plan message.
