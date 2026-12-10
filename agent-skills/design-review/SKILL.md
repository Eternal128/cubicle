---
name: design-review
description: Gives a page a design plan checked against its brief before code, then a critique for the five looks AI design falls into, decoration without meaning, scattered motion and self-cancelling CSS. For the frontend builder (before open_pull_request) and the code reviewer (read-only). Use with frontend-design when a page people judge by its look is built, restyled or reviewed.
---

# Design Review

> Cubicle's edition of `frontend-design` from anthropics/skills (Apache-2.0). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `frontend-design` and `design-directions` set the rules for the page. This skill adds a plan checked against the brief, and a critique. It never overrides them.

## When to use

- You're the frontend builder on a page `frontend-design` covers: after the design read and direction, before markup, and again before `open_pull_request`.
- You're the code reviewer and the pull request changes a page people look at (the pages `frontend-design` covers).
- Not for dashboards, tables, admin screens or multi-step forms, except their marketing parts.

## Before you start

1. `get_my_task`: read the brief for subject, audience, wording, references and constraints.
2. **Ground it in the subject's world.** Name the subject, the audience and the page's one job. If the task doesn't name the subject, infer it from the repo (README, package name, existing copy). If two readings give very different pages, ask one question with `ask_human`, with choices, and end your turn.
3. List three to five things from that world: its materials, tools, vernacular, artifacts. A bakery has flour sacks, proofing times and chalkboard prices. A CI tool has logs, exit codes and red and green runs. Distinctive choices come from this list, not from a style you like.

## 1. The five default looks

AI design falls into these whatever the subject. Each fits some brief, but by habit they are defaults, not choices.

| # | Cluster | Fingerprints in code |
|---|---|---|
| 1 | Warm cream, high-contrast serif display, terracotta accent | paper near `#F4F1EA`, accent near `#D97757` |
| 2 | Near-black page with one acid accent | `#0B0B0B` canvas, acid green or vermilion on everything that matters |
| 3 | Broadsheet | hairline rules, `border-radius: 0`, dense newspaper columns |
| 4 | SaaS card kit | identical rounded cards, the same radius on everything, `rgba(0,0,0,.1)` shadow under each, gradient washes as decoration |
| 5 | Template chrome | tracked ALL-CAPS eyebrow over every heading, meta joined with ` · `, labels built as "WORD", a spaced dash, then a fragment, `#111` standing in for black, mono for small labels, `→` after link text |

Use one only when the brief asks for it, in its own words or for a reason only that look serves. Where the brief leaves an axis free (color, type, layout), don't spend that freedom on a cluster. Cluster 4 means identical cards, one radius and one black shadow on all content, so `frontend-design`'s one radius system still holds; mono labels belong to directions 1, 3 and 9. A `style-recipes` recipe chosen from the brief brings its own tokens.

**Directions that sit close to a cluster.** `design-directions` 4 (warm editorial paper) is near cluster 1, 2 (midnight product) near cluster 2, and 5 (broadsheet) near cluster 3. Pick one only with a reason from the brief, written as the brief's words: "Direction: 4, because the brief says 'quiet and literary' and readers come for long essays." A reason that fits any page ("it feels premium", "it's modern") is not one: pick another direction. Then move off the cluster's exact defaults:

- **4:** a paper tone that isn't `#F4F1EA`; spruce, ink blue or burnt orange, not terracotta near `#D97757`; a serif chosen for the subject (never Fraunces or Instrument Serif, per `frontend-design`).
- **2:** a cool, muted accent on the primary action, focus ring and links only, never acid green or vermilion; depth from the surface ladder.
- **5:** only with many real pieces to list; every rule separates real stories; one lead story larger; a headline serif that isn't the first one you'd reach for.

## 2. Plan, then review the plan

Work in two passes, both before any markup.

**Pass 1: the plan** (in your reasoning; its summary goes in the PR body):

- **Color:** 4-6 named hex values with roles (paper, surface, ink, muted ink, rule, accent), at most one accent, for both themes. Ink is tinted toward the palette: not a stock `#111`, not pure `#000`.
- **Type:** the typefaces and their roles. One family or two clearly distinct ones. The scale from `frontend-design`.
- **Layout:** one sentence, plus an ASCII wireframe of the first screen and one section. State the alignment: left, centered or justified.
- **Principles:** two or three lines on what makes this page unlike any other, tied to the subject list.
- **The bold move:** the one memorable element.

```
+--------------------------------------------+
| logo                        menu    order  |
|                                            |
| Bread out of the oven      [ photo of the  |
| at 7:10 every morning.       8 a.m. rack ] |
| [ Order for tomorrow ]                     |
+--------------------------------------------+
```

**Pass 2: review it against the brief.**

1. **The similar-prompt test.** Imagine a similar prompt (another bakery's page, another SaaS landing). Would your plan land in the same place? Each part that would is a default: revise it toward the subject list.
2. Check each part against the five clusters. A match the brief didn't ask for gets revised.
3. Note what you changed and why. Only then write code.

## 3. Rules for the page

- **Spend boldness in one place.** One memorable element; the rest is quiet. On a landing or home page it sits on the first screen and fills at least a third of it at 1280px: at body size below the fold it is a detail. On a site that already has a look, keep its system and take the bold move from this page's content, such as a case study's results.
- **Open with the subject.** The hero shows the most characteristic thing in the subject's world. A big number with a small label, supporting stats and a gradient accent is the default hero: use it only when that number is the story.
- **Structure is information.** Borders, dividers, eyebrows, labels and numbering must encode something about the content. Numbering only for a real sequence (steps, a timeline, a ranking). Test: reorder the items; if no number becomes wrong, drop the numbers.
- **Type treatments.** One word accented in a headline (italic, bold or a color) is a default: use it only when that word is the point, and then in the same family. All-caps labels stay within `frontend-design`'s one per three sections, and only when they say what the heading doesn't.
- **One orchestrated motion moment.** One page-load sequence or one reveal beats scattered effects. Fade-and-slide-up on every section and hover transitions on every card read as generated. `frontend-design`'s "reveals on key sections" means two or three. Too little fails too: no eased hover and no hero entrance is below `frontend-design`'s motion floor (dial 3).
- **Remove one accessory.**
- **Words:** `plain-writing` covers the copy.

## 4. CSS specificity traps

- **Two rules, one property, one element.** `.section { padding: 6rem 0 }` and `.cta { padding: 2rem }` both hit `<section class="section cta">`; source order decides, often wrongly. Give each property one owner: the space between sections belongs to one rule (`gap` on the parent, or `.section + .section`), padding inside a component to the component.
- **Element versus class.** `main > section` loses to `.hero`, but `section.cta` beats `.hero`. Keep selectors to one class. No ids for styling, no `!important` against your own rules.
- **Theme overrides.** `[data-theme="dark"] .card` beats `.card--accent`, so the accent vanishes in dark mode. Switch themes by changing custom property values, not by redeclaring component rules.
- **Collapsing margins.** Vertical margins between sections collapse to the larger one. Prefer `gap` or padding.

For each component class, find every rule that matches it and confirm which wins.

## If you're building

1. After the design read and direction, write the plan and review it (section 2).
2. Build with `frontend-design`.
3. **Self-critique by reading.** No browser: read the markup and CSS as a checker would:
   - The first screen: is the bold move on it, large, and the subject's, not a template's? Is half of it empty? Work it out from the CSS: a line is about its characters × font size × 0.55 wide (0.6 in mono). A 76px line of 16 characters is about 670px of a 1088px container: with nothing beside it, the rest is empty. Set it larger or put the bold object beside it.
   - The tokens: do the hex values match the plan, with one accent?
   - Search the styles and markup for each cluster's fingerprints in the table. Every hit needs a reason from the brief.
   - List each animation and its trigger. More than one page-load moment, or reveals on over three sections: cut back. None: add the floor.
   - Run the specificity check in section 4.
   - Remove one accessory.
   - Run the similar-prompt test on the finished page, not the plan.
4. Fix what fails before `open_pull_request`.

## If you're reviewing (read-only)

You read; you never edit or run anything.

1. `get_my_task`: read the brief and the PR body's plan. No plan in the body is itself a finding.
2. Read the tokens and styles first, then the hero's markup, then each section.
3. Check: the code matches the plan; the bold move is on the first screen and no half of it is empty (estimate line widths from the CSS); the direction's reason comes from the brief and borrows from the subject list; each cluster present was asked for; `frontend-design`'s rules hold (one accent, one radius system, the hero limits, no three equal cards, labels within one per three sections, contrast in both themes, reduced motion, the 768px rule, no em or en dashes); numbering only on sequences; one orchestrated motion moment; no specificity conflicts.
4. Grade:

   | Finding | Severity | Axis |
   |---|---|---|
   | A broken `frontend-design` rule | `required` | `accessibility` for contrast, focus and motion; `readability` otherwise |
   | A cluster the brief didn't ask for, or direction 2, 4 or 5 with no reason from the brief | `required` | `readability` |
   | CSS that cancels itself so one of those rules breaks (the hero no longer fits, the mobile rule loses) | `required` | `correctness` |
   | Taste: a bolder hero, an accessory to remove, a weaker plan part | `optional` | `readability` |
   | Small polish | `nit` | `readability` |

   Only the first three rows block. Never block on taste. "I'd have picked another font" is `optional` at most.
5. Cite file and line, and name the move: "`src/styles/tokens.css:12` sets `--accent: #d97757` on a cream paper: cluster 1, which the brief doesn't ask for. Pick an accent from the subject list, for example the bakery's oven-brick red."
6. Say in the summary that nothing was seen in a browser.

## Red flags

- The plan was written after the code, or isn't in the PR body.
- Nothing on the page comes from the subject list: the same page would fit any other business.
- Every section fades up; every card lifts on hover.
- 01 / 02 / 03 on items that aren't steps.

## Done when

- **Builder:** the `open_pull_request` body has, beside what `frontend-design` asks: the subject list, the plan (hex values with roles, typefaces with roles, the layout sentence, the principles, the bold move), what the plan review changed and why, any cluster the brief asked for, the accessory removed, and that nothing was checked in a browser.
- **Reviewer:** `submit_review` with every finding cited by file and line, severities from the table, at least one `doneWell`, and the summary saying nothing was seen in a browser.
