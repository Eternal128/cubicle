# Giving every agent a craft, without giving it contradictions

*2026-12-02 · James William Hanzell · ADR [024](../024-agent-skills.md)*

I asked a simple question about Cubicle: do the agents actually have different skills? The honest answer was "sort of". A frontend builder's brief said:

```ts
// src/shared/skills.ts (before)
frontend: { title: "Frontend", focus: "UI, pages, components, styling and accessibility: anything people see and click" },
```

That one line, pasted into the brief, was the whole difference between Ada (frontend) and Linus (backend). Same tools, same method, same everything else. The checkers were in better shape, because I'd already adapted the agent-skills personas into their prompts ([018](../018-code-reviewer.md), [019](../019-auditors-and-rooms.md)). But nobody on the team had been told *how* to build: slice the work, write the failing test first, debug from the cause, leave the bar where it is.

[addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) has exactly that, as 26 Claude Code skills, MIT licensed. So the job looked easy: give the agents the skills. It wasn't, and this post is about why.

## The skills assume a different world

I read all 26 skills, the five personas and the shared checklists (about 360 KB of SKILL.md). They're good: concrete thresholds, red flags, "common rationalizations" an agent uses to cut corners. But they're written for one person and one agent in a terminal, and they say so all the time. A few of many:

- `spec-driven-development` ends a phase with "STOP YOUR TURN IMMEDIATELY" and asks the human to approve a spec saved to `spec/SPEC-<id>.md`.
- `planning-and-task-breakdown` writes `tasks/plan.md` and `tasks/todo.md`. My lead can't write files at all.
- `git-workflow-and-versioning` names branches `feature/…` and tags with `git push origin v1.4.0`. Cubicle's `open_pull_request` refuses anything but `feat/`, and agents can never push.
- `interview-me` says outright not to run in non-interactive contexts, and argues that listing options widens the search. Cubicle's `ask_human` is built on 2-4 options.
- `accessibility-engineering` starts with `npx --yes @axe-core/cli … http://localhost:3000`. No browser, no download, no server.
- `doubt-driven-development` pipes a prompt to `codex exec … < /tmp/doubt-prompt.md`.

None of this is a flaw in the pack. It's the pack being honest about where it runs. But a Cubicle agent told "stop and wait for approval" by a skill and "never wait, use `ask_human` and end your turn" by its brief gets two orders. In my experience, an agent with two orders follows neither cleanly.

## The options

**1. Paste the skills into the brief.** The brief goes in with `--append-system-prompt`, so this is one line of code. A frontend builder with six skills would carry about 40 KB of method in every turn, whether the turn needs it or not, and every contradiction above would sit right next to the rules it breaks. Lost on both counts.

**2. Point Claude Code at the upstream plugin.** `--plugin-dir` at a clone of the repo, and every agent sees all 26 skills. Nothing to maintain. But the reviewer would see a skill telling it to edit files, the lead would see one telling it to push, and the content could change under me with any upstream commit, unreviewed and untested. I want to run this on people's repos. No.

**3. Write short playbooks myself.** This was my first plan: a paragraph per specialty in the brief, like the auditors' `AUDITS` table. Cheap and safe, but it throws away most of what makes the pack good: the tables, the thresholds, the red-flag lists.

**4. Rewrite the skills for Cubicle, and give each role only its own.** Keep the method, change the mechanics. More work, and I now own 15 files that drift from upstream. This is what I did.

## Checking that per-role packs work headless

Before designing around `--plugin-dir`, I checked it does what I needed in `claude -p`. I made a one-skill plugin whose skill holds a made-up word, and asked Haiku for the word:

| Run | Skill tool | Setting sources | Loaded the skill | Cost |
| --- | --- | --- | --- | --- |
| A | allowed | default | yes | $0.0044 |
| B | not listed | default | yes | $0.0038 |
| C | allowed | `user` (what checkers use) | yes | $0.0038 |

So a pack per role works for every role, including the read-only ones running with `--setting-sources user`. The init event showed one more thing I didn't expect: the agent also sees *my* skills from `~/.claude`, 122 of them on my machine, in every mode. That was already true before this change. `--disable-slash-commands` would hide them, but it hides Cubicle's pack too, so for now the brief just tells agents which skills are theirs. It's in the ADR as a known limit.

## What a pack is

One list says who gets what:

```ts
// src/shared/agent-skills.ts
const BUILDER_CORE: AgentSkill[] = ["incremental-implementation", "test-driven-development", "debugging-and-error-recovery", "code-simplification"];

const BY_SPECIALTY: Record<Skill, AgentSkill[]> = {
  frontend: ["frontend-ui-engineering", "accessibility-engineering"],
  backend: ["api-and-interface-design", "security-and-hardening", "observability-and-instrumentation"],
  // ...
};
```

The briefs, the Claude Code adapter and the agent drawer all read it, so they can't disagree. Before a turn, the adapter copies that role's skills into a folder with a plugin manifest, named by a hash of the files:

```ts
// src/server/runtime/skill-pack.ts
const dir = join(packsDir, hash.digest("hex").slice(0, 16));
if (existsSync(join(dir, ".claude-plugin", "plugin.json"))) return dir;
```

Same skills, same folder, built once. An upgrade that changes a skill gets a fresh folder, so nobody runs on yesterday's text. The pack is built beside its final name and renamed into place, because two agents can start a turn at the same moment.

Only each skill's name and one-line description sit in the agent's context. The full text, 6-7 KB, arrives only in a turn that loads it. And the brief names the skills and settles the tie-break:

```
Your skills (Cubicle's editions of addyosmani/agent-skills). Load the one that fits with the Skill tool before you start, ...
- cubicle:frontend-ui-engineering: when you build or change anything people see and click
...
Where a skill and this brief disagree, this brief wins.
```

## Writing the editions

Fifteen editions came out of 26 skills. The rules for every one:

- Questions go through `ask_human`, and the agent ends its turn.
- Results go into `open_pull_request`, `report_tests` or `submit_review`, never into a file.
- Commands are the project's own, one plain command per call.
- Anything that can't be checked here, like what a screen reader announces, is still checked from the code, and marked as not verified.
- Advice follows the project's stack.

A skill used by both a builder and a checker gets a part for each. The reviewer is never told to edit, and the builder is never told to submit a review.

Some sources folded together:
- The best of `spec-driven-development` went into the lead's planning skill: list your assumptions first, turn a vague ask into lines you can test, sort boundaries into Always / Ask first / Never, and keep an out-of-scope list.
- `git-workflow-and-versioning` gave incremental implementation its commit discipline and the check of the staged diff for secrets.
- `constraint-driven-development` is a one-time setup interview, which doesn't fit. Its sharpest part, the list of ways an agent lowers the bar to get to green (a skipped test, a silenced check, a moved threshold), went to QA and the reviewer.

Eleven sources are out or folded in. `agent-skills/README.md` lists each with its reason.

I don't trust myself to catch every stray `&&` by eye, so a test reads every command a skill shows (backticks and code blocks) and fails on chained commands, forbidden git commands, tool downloads, global installs and attribution lines:

```ts
// test/unit/agent-skills.test.ts
["git commands no agent may run", /\bgit (push|merge|rebase|bisect|blame|reset|stash|switch|checkout|tag|worktree|rev-parse|merge-base)\b/],
```

It caught one false alarm on its first run: `pip install -r` in a description of a CI step, not something the agent runs. The regex now allows `-r`.

## What it costs

- **Drift.** The editions are mine now. Upstream will improve, and carrying changes over is a manual job with the same rules. The README says how.
- **A skill is advice.** An agent can skip loading one. Everything that must hold is still enforced by Cubicle's tools: the verdict checks, QA's test run, the spec checks. Skills raise the floor of the work; they don't replace the checks.
- **Context.** About 15 descriptions in every turn, plus a skill's full text in the turns that load one. That's small next to a repo's files, but it isn't zero.
- **I haven't measured the payoff.** I believe a builder that writes the failing test first and slices its work produces better PRs. I haven't shown it. The next step is the same set of tasks run with and without skills, comparing how often QA and the reviewer send work back. If skills don't move that number, they're decoration, and I'll say so.
