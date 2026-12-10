---
name: documentation-and-adrs
description: Writes docs that record why, not just what: architecture decision records (ADRs), API docs, READMEs, changelogs and inline notes on gotchas, and checks from git history whether a doc has drifted from its code. For the docs builder. Use when a task asks you to record a decision, document an API or feature, update a README or changelog, or fix docs that may be stale.
---

# Documentation and ADRs

> Cubicle's edition of `documentation-and-adrs` from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- Recording a decision that would be costly to reverse: a framework or major dependency, a data model, an auth approach, an API style, build or hosting choices.
- A public API or user-facing behaviour changed.
- The same thing keeps being explained, or a doc may no longer match the code.

Don't document what the code already says plainly, and don't write docs for throwaway code.

## Before you start

1. Read the task with `get_my_task`. Document what the task asks for; don't start new doc files it didn't ask for.
2. **Match the project's existing conventions first.** Look for existing ADRs and decision folders (`docs/adr/`, `docs/decisions/`, `doc/architecture/`), ADR tooling or config (an `.adr-dir` file), a CHANGELOG, and the README's layout. Match:
   - the folder, file extension and markup (Markdown or reStructuredText),
   - the numbering and file name pattern (continue `0007-title.md` or `ADR-007-Title.md`; never restart at 001 or add a second scheme),
   - the section headings already in use.
   If the evidence conflicts (two folders, two numbering schemes), pick the one the newest ADRs use and say so in the PR body. Use the default template below only when the project has no convention.
3. Read the code you are documenting. Every name, number, command and path you write must match it.

## Steps

### Write an ADR

Default layout (when the project has none), saved as `docs/decisions/NNNN-short-title.md`:

```markdown
# ADR-0004: Use PostgreSQL for the main database

## Status
Accepted (or Proposed, Superseded by ADR-NNNN, Deprecated)

## Date
2025-01-15

## Context
The problem and the constraints that matter.

## Decision
What we chose, in one or two sentences.

## Alternatives considered
Each option with its pros, its cons and why it lost.

## Consequences
What gets easier, what gets harder, what we now depend on.
```

Never delete or rewrite an old ADR. When a decision changes, write a new ADR that supersedes it, and change only the old one's status line to point at the new one.

### Comment the why, not the what

- Good: a comment on a rate limiter explaining that the window opens on the first request, so a client can briefly spend twice the limit around a reset.
- Bad: `// increment counter` above `counter += 1`.
- Document known gotchas where they bite ("must run before the first render, or the theme flashes; see ADR-0003").
- No `TODO` for something you could just do now. No commented-out code; git keeps history.

### Document APIs

For public functions, routes and library interfaces, use the project's existing style: doc comments next to the types (parameters, return value, the errors it throws, one short example), or the OpenAPI or schema file if the project keeps one. Every documented error and status code must exist in the code.

### README and changelog

- A README should cover what the project is, how to install and run it, the main commands, a short architecture overview linking to the ADRs, and how to contribute. Copy the commands from the manifest or scripts. Run the ones your brief allows; say in the PR body which you couldn't run. A runbook's steps (backup, restore, rotating a key) are commands someone will run in a bad hour: prove each with a test the project's test command runs, on a temp directory or database, so the doc and the test fail together when the code changes (`verification-before-done`).
- Changelog: follow the file's existing format. If it has none, group entries under Added, Changed, Deprecated, Removed, Fixed, Security, newest first, each written as the effect on users.
- When a doc has a change log of its own, **append** a dated entry saying why it changed. Never rewrite or merge earlier entries: git keeps the old text, but only the log keeps the reasons.

### Check for drift

Decide from git history, not from how confident a doc sounds. Run each command on its own:

```
git log -1 --format="%h %cs %s" -- src/rate-limiter.js
git log -1 --format="%h %cs %s" -- docs/rate-limiter.md
git log --oneline 4e1b2a9..HEAD -- src/rate-limiter.js
git show 9c0d7f3 -- src/rate-limiter.js
```

1. The first two show the last commit for the code and for the doc.
2. If the hashes are the same, they changed together: likely current.
3. Otherwise, list the code commits since the doc's last commit (the third command, using the doc's hash). If none, the doc is newer: likely current.
4. If there are some, read each one with `git show`. A commit order alone doesn't prove the doc is wrong; check whether the change touched behaviour the doc describes.
5. If either file has no history, the list looks cut off, or the order is unclear, report **"can't tell"**. Never report it as current.

### Review the prose

1. Mark what must survive the edit: names, numbers and units, commands, paths, links, conditions, trade-offs and stated uncertainty. Check each against the code.
2. Cut stock openings, promotional words and repeated summaries. Don't swap a weak claim for an invented example or a stronger promise.
3. Compare with the original. Put back any lost caveat, and flag facts you couldn't confirm instead of polishing them away.

## Red flags

- A second ADR folder or numbering scheme next to an existing one.
- An old ADR edited or deleted instead of superseded.
- A rewritten change log instead of an appended one.
- A doc called current when its order against the code couldn't be determined.
- Docs that restate the code instead of explaining intent.
- "The code is self-documenting." Code shows what, not why or what was rejected.
- "We'll document it when it settles." Writing the doc is the first test of the design.
- "I'll tidy the change log while I'm here." That destroys the only record of the reasons.

## Done when

- The decision, API or feature is documented in the project's own format and location, and the facts match the code.
- No commented-out code or stale TODOs are left in what you touched.
- Change logs were appended to, not rewritten. Drift findings say current, stale or can't tell, with the commits as evidence.

Then call `open_pull_request` with an imperative title ("Record the database choice in an ADR"), `tested.commands` for any commands you checked (or a `skipReason` such as "docs only; no behaviour changed"), and criteria with evidence (`file:line`, or the git log output).

Agent rules files (CLAUDE.md, AGENTS.md, `.claude/` and similar) are never yours to edit. If they look out of date, say so in the PR body under CONCERNS, with the line and the reason.
