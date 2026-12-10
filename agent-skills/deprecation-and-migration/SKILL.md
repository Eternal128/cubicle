---
name: deprecation-and-migration
description: Replaces or removes code that others depend on without breaking them: find every consumer (including the ones a search misses), keep the public contract or version it, move callers in green steps through an adapter, mark what is deprecated, and delete only at zero references. For every builder. Use when a task replaces a function, module, library, route, config key, CLI flag or data format, removes dead code, or renames something used outside its file.
---

# Deprecation and Migration

> Cubicle's edition of `deprecation-and-migration` from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

Code is a cost, and removing it is good work. But every behaviour someone can observe ends up depended on: the order of a list, the wording of an error, a field nobody documented (Hyrum's law). So removal is a migration, not a delete. For tables and columns, `database-design` has the schema steps (expand, backfill, contract). This skill covers everything else.

## When to use

- The task replaces one implementation with another: a helper, a module, a library, an HTTP client, a config format.
- The task removes something: dead code, a route, an option, a feature.
- A rename crosses files: an exported function, a type, a route, an event name, an env var, a CLI flag.

## Step 1: find every consumer

A text search finds most callers. It misses the ones that break in production. Check each row:

| Where consumers hide | How to find them |
|---|---|
| Direct imports and calls | Search for the name and the import path |
| Re-exports | `index.ts` barrels and `export *` that pass it on under the same or another name |
| Built names | Strings joined at runtime: `handlers[type + "Created"]`, `import(\`./${name}\`)`, routes built from config |
| Outside the code | Scripts in `package.json`, CI config, Dockerfiles, docs, examples, test fixtures, seed data |
| Outside the repo | Public routes, exported package APIs, CLI flags, webhook payloads, env vars, stored JSON and files written by older versions |

Write the list in your reasoning, with a count. The last row decides the rest: anything outside the repo is a **public contract**.

## Step 2: decide the shape of the change

| Situation | Do |
|---|---|
| Only internal consumers, all in this repo | Move every caller and delete the old one in this task, if it stays small. Otherwise expand, migrate, contract over several tasks |
| A public contract | Keep the old shape working. Add the new beside it, mark the old deprecated, and leave removal to a later, separate task the human decides on |
| No replacement exists yet | Build the replacement first. Never remove a capability with nothing to move to |
| Data written by older versions (files, JSON in a column, cache entries, queued jobs) | New code must still read the old format. Convert on read, or migrate the data in its own step |

If the task asks you to break a public contract and doesn't say the human decided that, `ask_human` with options: keep both for now (recommended), or break it with a version bump and a changelog line. End your turn.

## Step 3: migrate in green steps

Every commit leaves the build and tests passing. The usual order:

1. **Expand.** Add the new implementation beside the old. Test it on its own.
2. **Adapt.** Make the old entry point a thin adapter that calls the new one, translating shapes:

   ```ts
   /** @deprecated Use getTask(id: string). Kept for the v1 API. */
   export function fetchTask(id: number): LegacyTask {
     return toLegacy(getTask(String(id)));
   }
   ```

   Now there is one implementation and two doors.
3. **Migrate callers** in batches (a folder or a package per commit), running the tests after each.
4. **Contract.** When the search finds zero callers, delete the old entry point, its tests, its docs and its config. If a public contract still needs it, stop at step 2 and say so.

Behaviour, not only signatures: before switching a caller, compare what it relied on. Same ordering? Same errors for bad input? Same output for empty input? A test that runs the old and new on the same inputs and asserts equal results settles it cheaply.

## Marking what is deprecated

- Code: `@deprecated` in the doc comment, naming the replacement. Editors strike it through and type-checkers can warn.
- Runtime, for public surfaces: warn once per process, not on every call, and say what to use instead. An HTTP route can send a `Deprecation` header, and a `Sunset` header only when a removal date was decided.
- Docs and changelog: one line saying what is deprecated, what replaces it and, if decided, when it goes.

## Removing dead code

Before deleting code you believe is unused:
1. Run every row of the Step 1 table, not just the import search.
2. Check git history in your worktree with `git log` on the file for why it was added; a "temporary" fix may still guard a real case.
3. Delete the code, its tests, its fixtures, its config and its docs together. A test for deleted code is not coverage.
4. Run the full test suite and the type-check.

Don't remove code outside the task because it looks dead. Name it in CONCERNS instead.

## Red flags

- A rename done with search-and-replace and no list of consumers.
- A public route, flag, env var or exported function removed or changed in shape with no decision from the human.
- An old and a new implementation both carrying logic, drifting apart.
- A `@deprecated` with no replacement named.
- New features added to the deprecated path.
- Stored data from older versions that the new code can't read.
- Deleting a file because one search found nothing.

## Done when

- The consumer list is complete, with the outside-the-repo row answered.
- Public contracts still work, or the human decided to break them and the changelog says so.
- Every commit was green; the old path is gone, or is a thin, marked adapter with the reason in the PR body.
- The `open_pull_request` body lists the consumers moved, anything kept for compatibility, and any removal left for a later task.
