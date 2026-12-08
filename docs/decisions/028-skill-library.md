# 028: A deeper skill library for every role

**Status:** Proposed. Adds to [024](024-agent-skills.md) and [027](027-design-taste.md); changes neither.

## Context
After 024 every agent had a handful of engineering skills, all editions of one source, addyosmani/agent-skills. They are broad and sound, but thin where the work is hardest:

- **Design.** 027 gave the frontend builder taste and 16 directions. Pages still came out with the details missing: no pressed states, `transition: all`, the same easing everywhere, forms that block paste, components that break on a long name.
- **Testing.** QA and builders wrote tests that passed with the bug in place: expected values computed by the code under test, assertions on mocks, sleeps.
- **"Done".** Builders said "tests pass" in PR bodies without a fresh run, and argued with review findings or agreed with all of them without checking.
- **Backend and security.** Nothing covered schema and migration safety, Postgres query shape, idempotency and retries, or how to review a diff for security without false positives.

The best skills for these exist in other open repos, under licences we can use: obra/superpowers, anthropics/skills, vercel-labs, wshobson/agents, emilkowalski/skills, pbakaus/impeccable, getsentry/skills, mattpocock/skills, supabase/agent-skills, and the human's own installed copies of Leonxlnx/taste-skill skills.

## Decision
1. **24 more editions, same rules as 024.** Each is one `SKILL.md` under 12 KB, rewritten for Cubicle's agents: no browser, no installs, one plain command per call, questions through `ask_human`, results through the tools. The source's concrete rules and numbers stay; what an agent can't do goes.
2. **Only permissive licences.** MIT or Apache-2.0, each folder ships its source's licence, and `THIRD_PARTY_NOTICES.md` lists every source. Left out: trailofbits/skills and the OWASP-derived references in getsentry's security skill (CC-BY-SA), and repos with no licence (raunofreiberg/interfaces, openai/skills and others).
3. **Who gets what follows the work.** Every builder gets `test-quality`, `verification-before-done` and `receiving-review`. The frontend builder gets the design set (`style-recipes`, `visual-polish`, `site-navigation`, `site-completeness`, `interface-craft`, `motion-craft`, `design-review`, `craft-floor`, `redesign-audit`, `plain-writing`, `ui-stress-test`, `aria-patterns`, React skills). The backend builder gets `database-design`, `postgres-performance`, `backend-reliability`, `threat-modeling`. QA gets `test-quality`, `ui-stress-test`, `e2e-testing`, `flaky-tests`, `bug-hunt`. The reviewer gets `bug-hunt` and the design checks, so taste is now reviewed, not just advised. The security auditor gets `security-review` and `threat-modeling`; the lead gets `spec-writing`.
4. **Three more from the core source, rewritten where 024 left them out.** 024 skipped `source-driven-development` (it reads docs on the web), `deprecation-and-migration` and `shipping-and-launch` (deploys). Each has a part that fits one task and one pull request, so each now has an edition: `installed-source` reads the installed package's types, README and changelog instead of the web; `deprecation-and-migration` finds every consumer and moves callers in green steps; `release-readiness` adds a kill switch, startup config checks and ship notes with a true rollback, since agents never deploy. The first two go to every builder, the third to backend and devops.
5. **Tests guard it.** The skill test now accepts any listed source and licence, requires a `LICENSE` next to every skill not from addyosmani, and a `LICENSE.<owner>-<repo>` for every other source its credit line names.

## Consequences
- Agents see more skill descriptions in their brief: up to 27 for a frontend builder. Each is one line, and a skill's full text is only read in the turn it is loaded.
- The reviewer can now block a UI pull request for a broken design rule. That is new friction, on purpose.
- Many sources means more to keep up to date. Each folder's credit line names its source, so an update starts there.
- A skill is advice. Real runs showed that builders load the skills the brief names as a step; the rest depend on the description being clear about when.
