# 024: Skills for every agent, as Cubicle's editions of agent-skills

**Status:** Proposed. Builds on [ADR 004](004-headless-claude-code.md), [ADR 018](018-code-reviewer.md) and [ADR 019](019-auditors-and-rooms.md).

## Context
A builder's specialty was one sentence in its brief ("UI, pages, components, styling and accessibility"). A frontend builder and a backend builder had the same tools and the same method; only the label differed. The checkers were better off: their briefs carry method from the agent-skills personas (018, 019). But the method most people mean by "good engineering" (slice the work, test first, debug from the root cause, keep the bar where it is) wasn't in any brief.

[addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT) has that method as 26 Claude Code skills, about 360 KB. They're written for one person with one agent in a terminal, and they say so: in many places they tell the agent to push, tag, make `feature/` branches, write `tasks/plan.md`, stop and wait for a reply, run `npx axe` or Lighthouse, read docs on the web, or chain commands with `&&`. Cubicle's agents run headless, one task per turn, and can do none of those.

Claude Code 2.1.334 loads a plugin's skills with `--plugin-dir`. Checked by hand with a one-skill plugin and `claude -p` on Haiku (about $0.004 a run): the skill loads and gets used with the Skill tool allowed, with it left off the allow list, and with `--setting-sources user` (what the checkers run with). Only each skill's name and description sit in the context until the agent loads one.

## Decision
1. **Editions, not copies.** 15 skills in `agent-skills/`, each rewritten from one or more sources: the same method and concrete checks, done Cubicle's way. Questions go through `ask_human` and end the turn. Results go into `open_pull_request`, `report_tests` and `submit_review`, never files. Commands are the project's own, one plain command per call. What can't be checked here (a screen reader, a browser, a measurement) is checked from the code and named as not verified. Advice follows the project's stack. A skill shared by a builder and a checker has a part for each. Eleven sources are left out or folded in; `agent-skills/README.md` says which and why.
2. **A pack per role.** `src/shared/agent-skills.ts` is the one list of who gets what: the lead plans, every builder gets the core four (incremental implementation, test-driven development, debugging, simplification) plus their specialty's, and each checker gets the skill for what it checks. Before each turn, the Claude Code adapter builds that role's pack (a plugin named `cubicle` with copies of just those skills) and passes it with `--plugin-dir`. Packs are named by a hash of their files: built once, and rebuilt when an upgrade changes a skill.
3. **The brief names them and wins.** Every brief lists the agent's skills by the name Claude Code loads them by (`cubicle:test-driven-development`) with when to use each, and says the brief wins where a skill disagrees. `Skill` joins the read-only tools.
4. **The gaps in the personas go into the briefs.** The checks that Cubicle can lean on are in the prompts, not only the skills: the reviewer reads tests first, checks a finding against callers before reporting it, and treats a lowered bar as required; the security auditor starts from trust boundaries and never suggests rewriting history; QA covers boundaries, errors and order, at the lowest level that catches them.
5. **Visible and tested.** The agent drawer lists each person's skills. The office says "Reading the test driven development skill" when one is loaded, and the demo team loads skills like real agents. Tests check every promised skill exists, every shipped skill is used, and no skill shows a command a Cubicle agent mustn't run.

## Consequences
Builders work differently by specialty, and every role has a method behind it, at a small cost: about 15 skill descriptions in the context, and a skill's full text (6-7 KB) only in turns that load it. The skills ship in the npm package (about 100 KB).

Costs and limits:
- **The editions drift from upstream.** Updating is by hand, under the same rules, from the commit in `agent-skills/README.md`.
- **A skill is advice.** An agent can skip loading one. What must hold is still enforced by Cubicle's tools and checks, not by the skills.
- **Agents also see the human's own skills.** Headless Claude Code loads `~/.claude/skills` even with `--setting-sources user` (checked: 122 other skills on a dev machine). `--disable-slash-commands` would hide them, but it hides Cubicle's pack too. The brief tells agents their own pack is the one to use.
- A benchmark run measured it: version 2's six tasks, three runs each, with skills on and off (`bench/gates/RESULTS.md`, run 7). With skills the team was clean on 17 of 18 attempts, without them 15 of 18. Its own tests caught 87% of small breaks in its code, against 79%. It cost 19% more. That meets the rule set before the run, so skills stay on by default. The gap could still be chance (p = 0.60), and most of the extra cost is the checkers reading their skills.
- `agentSkills: false` in `.cubicle/config.json` turns skills off for a whole team, for comparisons like this one.
- **Claude Code only.** Skills load through Claude Code's Skill tool from the pack Cubicle installs. The Codex runtime ([ADR 022](022-codex-runtime.md)) has neither, so a Codex team works without skills, and its briefs don't mention them.
