# The agents' skills

These are the skills Cubicle's agents load while they work: Cubicle's editions of [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT, see [LICENSE](LICENSE)), rewritten from commit `e997ac5` (v0.6.18). One more, `frontend-design`, is Cubicle's edition of `design-taste-frontend` from [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) (MIT, see [its LICENSE](frontend-design/LICENSE)), rewritten from the version of December 2026. And `design-directions` is Cubicle's edition of [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) (MIT, see [its LICENSE](design-directions/LICENSE)), distilled from commit `7bbe41f`.

Each folder is a Claude Code skill: a `SKILL.md` with a name, a one-line description, and the method. Cubicle gives every agent a pack of just its role's skills with `--plugin-dir`. The agent sees each skill's description, and loads the full text with the Skill tool when the work calls for it. Why it works this way: [ADR 024](../docs/decisions/024-agent-skills.md).

## Who gets what

The list lives in [`src/shared/agent-skills.ts`](../src/shared/agent-skills.ts). In short:

| Who | Skills |
| --- | --- |
| Lead | planning-and-task-breakdown, api-and-interface-design |
| Every builder | incremental-implementation, test-driven-development, debugging-and-error-recovery, code-simplification |
| Frontend builder | + frontend-ui-engineering, frontend-design, design-directions, accessibility-engineering |
| Backend builder | + api-and-interface-design, security-and-hardening, observability-and-instrumentation |
| Testing builder | + test-engineering |
| DevOps builder | + ci-cd-and-automation, security-and-hardening |
| Docs builder | + documentation-and-adrs |
| QA | test-engineering, test-driven-development, debugging-and-error-recovery |
| Code reviewer | code-review-and-quality, code-simplification |
| Security auditor | security-and-hardening |
| Accessibility auditor | accessibility-engineering |
| Performance auditor | performance-optimization |

## Why editions, not copies

The originals are written for one person working with one agent in a terminal. Cubicle's agents run headless, one task at a time, with limits the originals don't know about. Copied as they are, the skills would tell agents to do things Cubicle forbids or can't do: push and tag, make `feature/` branches, write `tasks/plan.md`, stop and wait for the user, run `npx axe` or Lighthouse, read docs on the web, chain commands with `&&`. An agent told two different things does neither well.

So each edition keeps the source's method and its concrete checks (thresholds, checklists, red flags), and changes how the work is done:

- Questions go through `ask_human` and the agent ends its turn; nothing waits for a person mid-turn.
- Results go into Cubicle's tools (`open_pull_request`, `report_tests`, `submit_review`), not files.
- Commands are the project's own, one plain command per call, and only those the agent is allowed.
- What can't be checked here (a screen reader, a browser, a real measurement) is still checked from the code, and named as not verified.
- Advice follows the project's stack, not a favourite library.
- A skill used by a builder and a checker has a part for each, so a read-only checker is never told to edit.

`test/unit/agent-skills.test.ts` checks every edition: name and description, the credit line, and no command a Cubicle agent mustn't run.

## Design taste

`frontend-ui-engineering` says how to build UI that fits a project's design system. On a new page with no system, that left builders with nothing to fit, so they shipped plain, safe pages. `frontend-design` fills that gap. It keeps the source's method: a one-line design read before any code, three dials (variance, motion, density) set from the kind of page, one accent and one radius system, hero and layout rules, a list of AI tells, and a check before finishing. It drops what Cubicle's agents can't or mustn't do: install React, Tailwind, Motion, GSAP or icon packages, use an image generator, or check the page in a browser. The rules are written in plain CSS terms, so they fit any stack. Why: [ADR 026](../docs/decisions/026-design-taste.md).

Taste alone still tends toward one look. `design-directions` gives the builder 16 to choose from: monochrome precision, midnight product, terminal native, warm editorial paper, broadsheet, report cover, fashion austerity, cinematic dark, ruled spec sheet, soft atmosphere, playful blocks, bold friendly money, memo on tinted paper, enterprise trust, photo-first marketplace and retro web. Each is a family several real sites share in awesome-design-md's 134 DESIGN.md files, written as a recipe: when it fits, type, color, shape, layout and one signature move. The source files are 4 MB of single brands; the edition keeps the families and drops the brands. Agents take a recipe, never a company's name, logo, fonts or signature color.

## Left out

| Skill | Why |
| --- | --- |
| spec-driven-development, git-workflow-and-versioning, using-agent-skills | Their useful parts are folded into planning-and-task-breakdown and incremental-implementation. The rest is files, branches and approval gates Cubicle already handles. |
| browser-testing-with-devtools | Needs a Chrome DevTools MCP server, which agents don't have. |
| shipping-and-launch | Deploys, rollouts and rollbacks. Agents never ship; you merge. |
| source-driven-development | Built on fetching official docs from the web. Agents can't. |
| interview-me, idea-refine | Long live conversations with the user. Cubicle asks one question with choices. |
| doubt-driven-development | Spawns reviewers and calls other CLIs. Cubicle's checkers already are the second opinion; its stance is in code-review-and-quality. |
| constraint-driven-development | A one-time setup interview. Its "guard the bar" checks are in test-engineering and code-review-and-quality. |
| context-engineering, deprecation-and-migration | About setting up sessions and multi-deploy migrations, not one task and one pull request. |

## Updating

1. Read what changed upstream since `e997ac5`.
2. Carry the changes you want into the editions by hand, under the same rules.
3. Run `npm test`. The checks above catch the most common slips.
4. Update the commit here and in `THIRD_PARTY_NOTICES.md`.

For `frontend-design`, read what changed in `skills/taste-skill/SKILL.md` upstream, and carry over rules about taste, not about a stack. Keep it under the size the test allows.

For `design-directions`, read the DESIGN.md files added upstream since `7bbe41f`. Add a direction only when several sites share a look none of the 16 covers, and keep every direction's five parts.
