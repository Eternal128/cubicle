---
name: code-simplification
description: Makes code easier to read and change without changing what it does. For every builder (refactor tasks, and keeping your own change simple) and for the code reviewer (read-only: the pattern tables are things to flag). Use when code works but is harder to follow than it should be, when a task asks for a refactor or clean-up, or when reviewing a diff for needless complexity.
---

# Code Simplification

> Cubicle's edition of `code-simplification` from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- A refactor or clean-up task.
- Your own change works and its tests pass, but it feels heavier than it should.
- Reviewing a diff that adds nesting, indirection or duplication.

Skip it when the code is already clear, when you don't yet understand what it does, when the "simpler" version would be measurably slower on a hot path, or when the code is about to be rewritten anyway.

The goal is not fewer lines. It's code a new teammate understands faster than before.

## Before you start: understand it first

Don't remove a fence until you know why it's there. Answer these first:
- What is this code responsible for? What calls it, and what does it call?
- What are its edge cases and error paths? Which tests pin its behaviour?
- Why might it be written this way: performance, a platform limit, an old bug?

Builders can read the history for the reason:
```
git log --oneline -- src/billing/invoice.ts
git log -L :calculateTotal:src/billing/invoice.ts
git show 8c41d2e
```
Reviewers read the surrounding code and the diff from `get_my_task`.

Then read the project's conventions (its README, CONTRIBUTING and lint config, and neighbouring files) for imports, function style, naming, error handling and how much it annotates types. Simplifying against the project's style is just churn.

## Principles

1. **Keep behaviour exactly the same**: the same output for every input, the same errors, the same side effects in the same order. Existing tests pass without edits. If you aren't sure a change keeps behaviour, don't make it.
2. **Follow the project's conventions**, not your taste.
3. **Clarity over cleverness.** A one-line nested ternary is worse than four plain `if` returns.
4. **Don't overdo it.** Don't inline a helper whose name explained something, merge two simple functions into one complex one, or remove an abstraction that exists for testing.
5. **Stay in scope.** Simplify what the task touches, not the whole file.

## What to look for

**Structure**

| Pattern | Simplify by |
|---|---|
| Nesting 3+ levels deep | Guard clauses and early returns, or a named helper |
| Function over ~50 lines doing several jobs | Split into named functions |
| Nested ternaries | `if`/`else`, `switch` or a lookup object |
| Boolean flag arguments, like `send(true, false)` | An options object or two functions |
| The same condition checked in several places | One well-named predicate |

**Names and comments**

| Pattern | Simplify by |
|---|---|
| Generic names (`data`, `temp`, `result`) | Say what it holds (`unpaidInvoices`) |
| Abbreviations (`usr`, `cfg`) | Full words, except universal ones (`id`, `url`) |
| A name that hides behaviour (a `get` that writes) | Rename to say what it does |
| A comment that says *what* | Delete it |
| A comment that says *why* | Keep it |

**Redundancy**

| Pattern | Simplify by |
|---|---|
| The same 5+ lines in several places | One shared function |
| Dead code: unreachable branches, unused variables, commented-out blocks | Remove, once you've confirmed nothing uses it |
| A wrapper that adds nothing (`return await x()` in an `async` function) | Call the inner thing directly |
| A factory for one product, a strategy with one strategy | The direct version |
| A type assertion the compiler already infers | Remove it |
| A loop that builds an array by `push` | `filter`/`map`, or a comprehension in Python |
| An `if` that returns `true`, else `false` | Return the condition itself |

## If you're building

1. Make one simplification at a time. Run the tests after each one.
2. If they pass, commit it. If they fail, `git restore path/to/file` and think again.
3. Keep refactors in their own commits, separate from behaviour changes. A refactor the task didn't ask for goes under "didn't touch" in the PR body.
4. If a refactor would touch more than ~500 lines, don't do it by hand. `send_message` the lead to suggest splitting it or using a codemod.
5. When you're done, compare before and after. Is it really easier to follow? Does it fit the codebase? Is the diff clean? If not, revert it.

## If you're reviewing (read-only)

Use the tables above as a checklist for the diff. Don't edit anything. For each hit, add a `submit_review` finding with `axis: readability`, the `file` and `line`, the issue, and a concrete fix.
- Severity: `nit` or `optional` for style and naming. `required` when the complexity hides a bug, breaks a project convention, or duplicates logic that will drift. Give a fix for anything `required`.
- Set `outsideTask: true` for complexity that was already there before this change.
- If you can't tell why odd code exists, ask in the finding instead of demanding it be removed.
- Flag a refactor mixed into a feature change, and any "simplification" that changed a test or removed error handling.
- Name at least one thing done well in `doneWell`.

## Red flags

- You had to edit tests to make the simplification pass. You probably changed behaviour.
- The "simpler" version is longer and harder to follow.
- Renaming to suit your taste instead of the project's.
- Removing error handling "to make it cleaner".
- Simplifying code you don't understand.
- Many simplifications in one untested commit.
- "This might be useful later." Speculative abstractions are cost without value.
- "I'll refactor while I add this feature." Keep them separate.

## Done when

**Builder:** the existing tests pass unchanged, the build has no new warnings, lint is clean, each simplification is its own small commit, no error handling was weakened, and no dead imports are left behind. The PR body says the change is behaviour-preserving and how you checked.

**Reviewer:** every flagged pattern is a finding with a file, line and fix, sorted by severity, with pre-existing issues marked `outsideTask`.
