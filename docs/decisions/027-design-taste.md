# 027: Design taste for the frontend builder

**Status:** Proposed. Adds to [024](024-agent-skills.md); changes nothing in it.

## Context
In a real run, the team built a one-page portfolio site in a new repo. It worked: tested, accessible, light and dark. But it looked plain: a centered column, system fonts, a row of equal cards, one green accent and little else.

The reason was in the frontend builder's skills. `frontend-ui-engineering` says to fit the project's design system: use its tokens, its radius scale, flat color. That is right in a project that has a system. In a new repo there is nothing to fit, so "fit what's there" turns into "pick the safest thing". Nothing told the builder how to choose a look.

[Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) (MIT) has a skill for exactly this, `design-taste-frontend`. It reads the brief, sets three dials, builds a small system, and bans a long list of AI tells. It is about 87 KB, and much of it assumes React, Tailwind, Motion, GSAP, icon packages, an image generator and a browser. Cubicle's agents can't add dependencies on their own, have no image generator, and can't open a browser.

## Decision
1. **An edition, like the others.** `agent-skills/frontend-design/SKILL.md` keeps the method and the concrete rules: the one-line design read, the dials and their presets, type, color, shape and theme rules, hero and layout rules, image rules, motion with a reason, copy rules and the AI tells, and the check before finishing. It drops what doesn't fit Cubicle: stack choices, code for animation libraries, design-system install commands, and the image generator. Rules are in plain CSS terms, so they work in any stack. It is under 12 KB, like every skill.
2. **Frontend builders only.** It joins the frontend specialty, after `frontend-ui-engineering`, which now tells the builder to load it for a page people look at, or when the project has no tokens yet. A project with a design system keeps its own; the skill then only removes AI tells.
3. **What it decides goes in the pull request.** The design read, the dials, the fonts and palette, and any placeholder image or web font are in the PR body, so the human sees the direction at review.
4. **Many looks, not one.** Taste rules alone pull every page toward the same "good" look. A second edition, `agent-skills/design-directions/SKILL.md`, from [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) (MIT), gives 17 directions, each a family several real sites share (the 17th, place sign, from wayfinding), written as a recipe (fits, type, color, shape, layout, signature). The builder lists two or three that fit the read, picks the one a template would least likely produce (the plainest for trust-first pages), and names it in the PR. The source is 134 single-brand files and 4 MB; shipping them would blow the skill size limit and invite copying a brand, so the edition keeps families and forbids brand names, logos, proprietary fonts and signature colors.
5. **Its core can't be trimmed by accident.** A test checks that the skill still holds its main rules and has no em or en dash, and that every direction keeps its five parts.

## Consequences
- Pages from the frontend builder should come out with a direction instead of a default. A skill is advice: the builder can skip it, and nothing enforces taste the way checks enforce tests.
- Two more descriptions in a frontend builder's context, and up to about 22 KB more in turns that load both skills.
- Placeholder images come from picsum.photos when the task allows external images. They are listed in the PR as needing real ones.
- The reviewer doesn't check design. If builders skip the skill, a design part for the reviewer is the next step.
- Updating is by hand from upstream, under the same rules as the other editions.
