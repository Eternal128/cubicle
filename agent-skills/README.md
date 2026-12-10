# The agents' skills

These are the skills Cubicle's agents load while they work. Each is Cubicle's own edition of an open-source agent skill, rewritten for agents that run headless with Cubicle's limits. The engineering core comes from [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT, see [LICENSE](LICENSE)), rewritten from commit `e997ac5` (v0.6.18). The rest come from other MIT and Apache-2.0 sources, listed under [Sources](#sources); each of those folders holds its source's licence next to the skill.

Each folder is a Claude Code skill: a `SKILL.md` with a name, a one-line description, and the method. Cubicle gives every agent a pack of just its role's skills with `--plugin-dir`. The agent sees each skill's description, and loads the full text with the Skill tool when the work calls for it. Why it works this way: [ADR 024](../docs/decisions/024-agent-skills.md).

## Who gets what

The list lives in [`src/shared/agent-skills.ts`](../src/shared/agent-skills.ts). In short:

| Who | Skills |
| --- | --- |
| Lead | planning-and-task-breakdown, spec-writing, api-and-interface-design, threat-modeling, plain-writing |
| Every builder | incremental-implementation, test-driven-development, test-quality, verification-before-done, debugging-and-error-recovery, code-simplification, receiving-review, installed-source, deprecation-and-migration, documentation-and-adrs |
| Frontend builder | + frontend-ui-engineering, frontend-design, design-directions, style-recipes, visual-polish, site-navigation, site-completeness, interface-craft, motion-craft, design-review, craft-floor, redesign-audit, plain-writing, ui-stress-test, aria-patterns, accessibility-engineering, react-performance, react-composition |
| Backend builder | + api-and-interface-design, database-design, postgres-performance, backend-reliability, security-and-hardening, threat-modeling, observability-and-instrumentation, release-readiness, ci-cd-and-automation |
| Testing builder | + test-engineering, e2e-testing, flaky-tests |
| DevOps builder | + ci-cd-and-automation, release-readiness, flaky-tests, security-and-hardening |
| Docs builder | + documentation-and-adrs, plain-writing, api-and-interface-design |
| QA | test-engineering, test-quality, ui-stress-test, e2e-testing, flaky-tests, bug-hunt, test-driven-development, debugging-and-error-recovery, verification-before-done |
| Code reviewer | code-review-and-quality, bug-hunt, code-simplification, test-quality, design-review, craft-floor, interface-craft, site-navigation, site-completeness, motion-craft, redesign-audit, ui-stress-test, database-design, backend-reliability |
| Security auditor | security-and-hardening, security-review, threat-modeling, bug-hunt |
| Accessibility auditor | accessibility-engineering, aria-patterns, interface-craft |
| Performance auditor | performance-optimization, react-performance, postgres-performance, database-design |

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

`frontend-ui-engineering` says how to build UI that fits a project's design system. On a new page with no system, that left builders with nothing to fit, so they shipped plain, safe pages. `frontend-design` fills that gap. It keeps the source's method: a one-line design read before any code, three dials (variance, motion, density) set from the kind of page, one accent and one radius system, hero and layout rules, a list of AI tells, and a check before finishing. It drops what Cubicle's agents can't or mustn't do: install React, Tailwind, Motion, GSAP or icon packages, use an image generator, or check the page in a browser. The rules are written in plain CSS terms, so they fit any stack. Why: [ADR 027](../docs/decisions/027-design-taste.md).

Taste alone still tends toward one look. `design-directions` gives the builder 16 to choose from: monochrome precision, midnight product, terminal native, warm editorial paper, broadsheet, report cover, fashion austerity, cinematic dark, ruled spec sheet, soft atmosphere, playful blocks, bold friendly money, memo on tinted paper, enterprise trust, photo-first marketplace and retro web. Each is a family several real sites share in awesome-design-md's 134 DESIGN.md files, written as a recipe: when it fits, type, color, shape, layout and one signature move. The source files are 4 MB of single brands; the edition keeps the families and drops the brands. Agents take a recipe, never a company's name, logo, fonts or signature color.

## The deeper library

The engineering core says what good work looks like. These editions add the depth each role was missing. Each row says what the skill adds and where it comes from.

**Design (frontend builder, and the reviewer for pages people look at)**

| Skill | Adds | From |
| --- | --- | --- |
| design-review | A design plan checked against the brief before any markup, a test for the five looks AI design falls into, and CSS rules that cancel each other | anthropics/skills |
| style-recipes | Four styles taken all the way (utilitarian minimalism, industrial brutalism, soft structuralism, kinetic editorial), each with light and dark tokens | Leonxlnx/taste-skill |
| visual-polish | The finish layer: one light source, tinted shadows, nested radii, spacing rhythm, finished controls | Leonxlnx/taste-skill, vercel-labs/web-interface-guidelines |
| site-navigation | The header and nav designed with the hero: a wordmark, 3-5 links in the visitor's words, the current page, sticky rules and a phone menu that never wraps | Leonxlnx/taste-skill |
| site-completeness | A new site ships whole: sections from true facts, drawn pictures, a bundled Lucide icon pack, web fonts, a motion recipe, footer, head tags, favicon and 404 | anthropics/skills, emilkowalski/skills |
| interface-craft | Focus, hit targets, forms, loading and optimistic states, URL state, type details, theming | vercel-labs/web-interface-guidelines, vercel-labs/agent-skills |
| motion-craft | Whether a change should move at all, then fixed durations, curves, stagger caps and reduced motion | emilkowalski/skills |
| craft-floor | The measurable floor (contrast, measure, line height, targets, every state) and a five-part audit scored 0 to 4 | pbakaus/impeccable |
| redesign-audit | What to keep before a redesign (URLs, form names, brand), an audit by area, and a fix order | Leonxlnx/taste-skill |
| ui-stress-test | Worst-case data through the real boundary: long names, zero and 1,000 rows, missing fields, right-to-left text | emilkowalski/skills |
| aria-patterns | Role, name, states, keys and focus for 14 widgets, checked from the code | wshobson/agents |
| plain-writing | Words on the page and in docs: short, specific, no filler, errors a person can act on | wshobson/agents, anthropics/skills, vercel-labs/web-interface-guidelines |
| react-performance, react-composition | Waterfalls, bundle size and re-renders; compound components instead of boolean props | vercel-labs/agent-skills |

**Backend**

| Skill | Adds | From |
| --- | --- | --- |
| database-design | Schema rules, keyset pagination, isolation fixes, and migrations that don't lock a table | wshobson/agents |
| postgres-performance | Indexes, query plans, connection use and row-level security, ranked by impact | supabase/agent-skills |
| backend-reliability | Checks at every layer, timeouts, retries, the outbox, jobs that can run twice, graceful shutdown | wshobson/agents, obra/superpowers |
| threat-modeling | A data-flow sketch, STRIDE per element, and a threat-to-mitigation-to-test table | wshobson/agents |

**Every builder, QA and review**

| Skill | Adds | From |
| --- | --- | --- |
| verification-before-done | No claim without a fresh run: the command, the output, then the claim | obra/superpowers |
| test-quality | Tests that test real behaviour, not mocks; what a good assertion looks like | obra/superpowers |
| receiving-review | Check each finding against the code, fix or push back with evidence, no thanks | obra/superpowers |
| flaky-tests | Wait for conditions, not time; find and fix the cause of a flaky test | obra/superpowers, wshobson/agents |
| e2e-testing | Real-browser tests that find elements as a person does and never sleep | anthropics/skills, wshobson/agents |
| bug-hunt | A fixed list for every changed file, a hunt for silent failures, and proof for each finding | getsentry/skills, anthropics/claude-plugins-official |
| security-review | Trace attacker input to a sink before flagging; report only what an attacker can use | getsentry/skills |
| spec-writing | The spec before the slicing: testable lines, shared interfaces, a test seam per line | mattpocock/skills, obra/superpowers |
| installed-source | Library calls checked against the installed version's types, README and changelog, since agents can't read docs on the web | addyosmani/agent-skills |
| deprecation-and-migration | Every consumer found (including built names and outside the repo), public contracts kept, callers moved through an adapter in green steps | addyosmani/agent-skills |
| release-readiness | A kill switch with both states tested, config checked at startup, and ship notes with a rollback that is true. Agents never deploy; this hands you a change you can release and roll back from the pull request alone | addyosmani/agent-skills |

## Sources

Every source is MIT or Apache-2.0. Each folder holds its sources' licences: `LICENSE` for the first source in its credit line, `LICENSE.<owner>-<repo>` for any other. [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) lists them all.

| Source | Licence | Used for |
| --- | --- | --- |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT | The engineering core (18 skills) |
| [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | MIT | frontend-design, style-recipes, visual-polish, site-navigation, redesign-audit |
| [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) | MIT | design-directions |
| [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 | design-review, e2e-testing, plain-writing, site-completeness |
| [anthropics/claude-plugins-official](https://github.com/anthropics/claude-plugins-official) | Apache-2.0 | bug-hunt |
| [vercel-labs/web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines) | MIT | interface-craft, visual-polish, plain-writing |
| [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | MIT | react-performance, react-composition, interface-craft |
| [obra/superpowers](https://github.com/obra/superpowers) | MIT | verification-before-done, test-quality, receiving-review, flaky-tests, backend-reliability, spec-writing |
| [wshobson/agents](https://github.com/wshobson/agents) | MIT | database-design, backend-reliability, threat-modeling, aria-patterns, plain-writing, e2e-testing, flaky-tests |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | MIT | motion-craft, ui-stress-test, site-completeness |
| [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | Apache-2.0 | craft-floor |
| [getsentry/skills](https://github.com/getsentry/skills) | Apache-2.0 | bug-hunt, security-review |
| [supabase/agent-skills](https://github.com/supabase/agent-skills) | MIT | postgres-performance |
| [mattpocock/skills](https://github.com/mattpocock/skills) | MIT | spec-writing |

Not used, because their licences don't allow an edition here: trailofbits/skills (CC BY-SA), the OWASP-derived reference files in getsentry's security-review (CC BY-SA), and repositories with no licence.

## Left out

| Skill | Why |
| --- | --- |
| spec-driven-development, git-workflow-and-versioning, using-agent-skills | Their useful parts are folded into planning-and-task-breakdown and incremental-implementation. The rest is files, branches and approval gates Cubicle already handles. |
| browser-testing-with-devtools | Needs a Chrome DevTools MCP server, which agents don't have. |
| interview-me, idea-refine | Long live conversations with the user. Cubicle asks one question with choices. |
| doubt-driven-development | Spawns reviewers and calls other CLIs. Cubicle's checkers already are the second opinion; its stance is in code-review-and-quality. |
| constraint-driven-development | A one-time setup interview. Its "guard the bar" checks are in test-engineering and code-review-and-quality. |
| context-engineering | About setting up sessions, which Cubicle does for its agents. |

## Updating

1. Read what changed upstream since `e997ac5`.
2. Carry the changes you want into the editions by hand, under the same rules.
3. Run `npm test`. The checks above catch the most common slips.
4. Update the commit here and in `THIRD_PARTY_NOTICES.md`.

For `frontend-design`, read what changed in `skills/taste-skill/SKILL.md` upstream, and carry over rules about taste, not about a stack. Keep it under the size the test allows.

For the other editions, read what changed in the source skill named in the credit line, and carry over method, not tooling. Keep each one's licence files current.

For `design-directions`, read the DESIGN.md files added upstream since `7bbe41f`. Add a direction only when several sites share a look none of the 16 covers, and keep every direction's five parts.
