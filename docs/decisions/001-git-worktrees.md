# 001: One git worktree per worker

**Status:** Accepted

## Context
Several agents edit the same repo at the same time. They must not overwrite each other's files, and they must never touch the human's own checkout.

## Decision
Each worker gets a `git worktree` under `.cubicle/desks/<name>`, on its task's `feat/<slug>` branch, created from the base branch. Cubicle hides `.cubicle/` through `.git/info/exclude`, so the repo's `.gitignore` is untouched.

## Why not the alternatives
- **Full clones:** slow and heavy for big repos, and they need their own fetches.
- **One shared checkout with branch switching:** agents would trample each other.
- **Containers only:** strong isolation, but heavy to require for a first run. They come later as an optional runtime (Phase 4).

## Consequences
Worktrees share the object store, so creating a desk is instant. A branch can be checked out in only one worktree, which matches "one task, one worker".
