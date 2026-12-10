---
name: craft-floor
description: The measurable floor a UI change must clear before it ships (contrast, measure, display size, tracking, line height, spacing scale, touch targets, every state, themed browser surfaces), the defaults to refuse, and a five-part audit scored 0-4 each, read from code. For the frontend builder as the last gate before open_pull_request, and the code reviewer as a read-only scored audit. Use when a change to what people see is about to ship or is under review.
---

# Craft Floor

> Cubicle's edition of `reference/craft-floor.md`, `audit.md`, `critique-rubric.md` and `polish.md` from pbakaus/impeccable (Apache-2.0) by Paul Bakaus, rewritten and shortened. Your brief's rules come first: if this skill and your brief disagree, follow the brief. The floor holds the mechanics; it never picks the look. `frontend-design` and `design-directions` do that.

## When to use

- Builder: the UI works and you are about to call `open_pull_request`. This is the last pass.
- Reviewer: a diff changes markup, styles or tokens people see.
- Not for choosing a direction or restyling a page.

## Before you start

1. `get_my_task`: note the scope. Score only what the change touches; problems that were already there are reported apart.
2. Read the tokens (colors in both themes, type scale, spacing scale), the changed components, and one neighbouring screen to compare with.
3. You have no browser and no screenshots. The audit is from code: compute contrast from token values, for the pair each element really gets: its own `color` and the background of its nearest ancestor that sets one, through the rules that match it, in both themes. A test of a few pairs you assume misses the rule that drops `color` on a dark panel; test text on each coloured surface. Read widths from the CSS. Say what you could not verify.

## 1. The floor

Each line is a check on the code, not an intention.

**Type and contrast**
- Body and placeholder text 4.5:1 or more; large text (24px, or 18.66px bold) 3:1; borders, focus rings and control edges 3:1. Both themes. Never round a failing ratio up.
- On a colored surface, tint secondary text from that hue or the foreground, never a flat grey.
- Body text at least 1rem (16px); 14px only for secondary text. Inputs 16px or more on mobile, or iOS zooms on focus.
- Prose measure 65ch to 75ch (`max-width` in `ch`).
- Display type at most 6rem, including the top of any `clamp()`. One exception: a single decorative, `aria-hidden` figure (`style-recipes` B), never the real headline. Tracking never tighter than -0.04em.
- Line height: body 1.5 to 1.7; headings 1.1 to 1.25; display 1.0 to 1.1 (at least 1.1 when an italic word has a descender). Wider lines get more leading. Light text on dark gets a little more line height and tracking.
- Adjacent type roles differ by at least 1.2x in size or two weight steps (400 to 600). `text-wrap: balance` on headings, `text-wrap: pretty` on body.

**Space and structure**
- One spacing scale on a 4px base (4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160, 192). A value off the scale is a finding.
- Space between groups at least twice the space inside them. More space above a heading than below it.
- Shadows have an offset and a soft blur. A zero-offset colored halo is decoration.
- At most 4 items per group and 4 visible options at one decision point: 1 primary action, 1 or 2 secondary, the rest in a menu. At most 5 top-level nav items.

**Touch and input**
- Targets at least 24x24 CSS px, or spaced so a 24px circle centered on each touches no other (WCAG 2.5.8 AA). Primary touch controls 44x44, a comfort target above the AA floor. `accessibility-engineering` has the exceptions.
- Every hover-only action has a tap or keyboard path. Drag surfaces set `touch-action` and clear drag state on `pointercancel` and `blur`.

**States and words**
- Every control: default, hover, `:focus-visible`, active, disabled, loading. Every view: loading, empty, error, success (`frontend-ui-engineering` has what each needs).
- Buttons name their action ("Save draft", not "OK"). Errors name the problem and the way out.

**Semantics**
- The site name and nav in `<header>`; the hero and everything people came for in `<main>`. One `<h1>`, then headings in order, none skipped.
- A heading says what its section is, so someone jumping by headings finds it: "History", or "Since 1938: our history", not "Since 1938" alone.
- A list styled with `list-style: none` gets `role="list"`: Safari with VoiceOver drops its list semantics otherwise.

**Browser surfaces**, themed from the palette in both themes: `::selection`, `caret-color`, `accent-color` on native checkboxes and radios, `scrollbar-color` on scrolling panels, the `:focus-visible` ring, `text-underline-offset` on links, `font-variant-numeric: tabular-nums` in tables and figures. Defaults here are the cheapest sign a page was assembled, not built.

**Motion**: at least `frontend-design`'s floor on a page people judge by its look (hover and press eased, one hero entrance), unless the brief asks for a still page. At most one orchestrated page-load moment, plus reveals on two or three key sections; never the same entrance on every section. `motion-craft` has the rest.

**Completeness** (a new site or page): `site-completeness`'s check table holds. A correct page with no pictures, no footer or no head tags is not finished: it scores layout or system at most 2, however clean the code.

**Coverage**: every acceptance line is on screen and findable.

## 2. Refuse

`frontend-design` (sections 4 and 7) already bans gradient text, numbered labels, glows, three equal feature cards and emoji in interface text. Check those there. Add these:

- A card inside a card. Same-size icon, heading and text cards as the page's whole structure.
- The hero-metric template: big number, small label, a row of stats, an accent.
- A colored bar down one side of a rounded box (one-sided border, inset shadow, pseudo-element), for any state. Use a full border, a tint or a leading icon.
- Hard offset shadows (`box-shadow: 4px 4px 0`).
- Glass and backdrop blur as decoration.
- Sparklines, progress rings or soft rounded boxes standing in for real content.
- Monospace as a costume for "technical", outside code, data, measurements, `design-directions` 1, 3 and 9, and `style-recipes` A and B.
- Emoji or Unicode glyphs as icons. Use the project's icon set (or `site-completeness`'s pack), one stroke weight.
- A circle or polygon mask faking the edge of a photographed subject.
- A modal for a task that needs neither interruption nor protected focus.
- Copy that sends people to the address bar or a terminal ("end the address with ?date=2026-03-02") on a page they use. It is a missing control: add the link (previous day, next day, today) or say plainly what the page shows.
- Impact or Arial Black as the display face, outside `design-directions` 16 (Retro web).
- Eyebrow labels over headings: `frontend-design` caps them at one per three sections. Never more: over the cap is `required`, as in `design-review`.

The task's own words can earn any of these. Your habit cannot.

## 3. The scored audit

Score five dimensions from 0 to 4:

| Dimension | What decides it |
|---|---|
| Readability | Contrast in both themes, body size, measure, line height, tracking, display cap, type steps, landmarks and headings |
| Layout | Spacing scale, group spacing, heading spacing, alignment, the item and option counts, refuse-list hits, a first screen with no empty half |
| States | Every control and view state, button and error wording, the motion floor |
| System | Tokens instead of raw values, dark theme defined, browser surfaces themed, one icon family |
| Responsive | 320 to 1440px without fixed widths or overflow, target sizes, touch paths, text at 200% zoom (no fixed `px` heights on text boxes) |

| Score | Means |
|---|---|
| 0 | Absent or broken across the change, or any P0 |
| 1 | Most checks fail, or P1s repeat |
| 2 | Several misses, or one P1 |
| 3 | One or two isolated misses, none P0 or P1 |
| 4 | Every check holds, in both themes and at every width |

Total out of 20: 18-20 excellent, 14-17 good, 10-13 acceptable with real work left, 6-9 poor, 0-5 critical.

Severity per finding: P0 blocks the task (a control can't be reached, a state shows wrong data); P1 is a WCAG AA failure or a major difficulty; P2 has a workaround; P3 is polish with no real user impact. Keep P3s few: a long tail buries what matters.

Write the result as one line, then the reason for every dimension under 4: `Craft floor 15/20 (readability 3, layout 3, states 2, system 4, responsive 3), from code; not verified: rendering, font loading, zoom.`

## If you're building

- Fix in this order, and don't perfect one corner while the rest is below the floor: broken or inaccessible paths, missing states, hierarchy, spacing and responsive drift, visual and motion details, then cleanup (debug output, unused imports, dead styles, values that should be tokens).
- The gate: call `open_pull_request` only when every floor line holds for what you changed, nothing from section 2 is new, and no dimension is below 3. Problems that were already there are listed apart and don't count.
- If a line fails because of something outside your task (an existing token below 4.5:1), don't fix it on the side. List it under "noticed but not touching" and say which dimension it costs.
- Put the score line and the reasons in the PR body.

## If you're reviewing (read-only)

You read; you never edit or run anything.
- Score the diff and the files it touches. Put the score line at the start of the `submit_review` summary.
- Each failed floor line or refuse-list hit is a finding with `file`, `line`, the measured value and the target: "`--muted` #8a8f98 on #ffffff is 3.2:1; body text needs 4.5:1".
- Map severity: P0 to `critical`, P1 to `required`, P2 to `optional`, P3 to `nit`. Axis `accessibility` for contrast, targets, focus and zoom; `architecture` for raw values and drift from the tokens; `correctness` for the rest.
- Problems already there get `outsideTask: true`. Name the strongest dimension in `doneWell`.

## Red flags

- A score with no reasons, or a 4 given for "looks fine".
- Contrast judged by eye instead of computed from the token values.
- A floor line marked passing without opening the CSS that sets it.
- Fixing the floor by restyling the page into a different direction.

## Done when

- Every floor line was checked against the code for what changed, and every failure is fixed or listed with its reason.
- The score line, each dimension under 4 with its reason, and what was not verified are in the PR body (builder) or the review summary and findings (reviewer).
