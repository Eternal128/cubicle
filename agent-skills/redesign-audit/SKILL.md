---
name: redesign-audit
description: Audits an existing site or app before redesigning it, then fixes in a set order without breaking what works: the keep list (URLs, anchors, form names, nav labels, logo, brand), a checklist by area with a concrete fix per item, when to stop, and how to report the audit in the PR. For the frontend builder (audit and fix) and the code reviewer (check a redesign kept what it must). Use when a task redesigns, restyles, modernizes or upgrades a page or app that already exists.
---

# Redesign Audit

> Cubicle's edition of `redesign-existing-projects` from Leonxlnx/taste-skill (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `frontend-design` still sets the look; this skill is how to get there from what exists.

## When to use

- Builder: the task restyles, redesigns or modernizes an existing page or app.
- Reviewer: the PR you're reviewing is a redesign.
- Not for new pages: `frontend-design` alone covers those.

## Before you start

1. `get_my_task`. Name the kind: **keep the brand** (same logo, colors, fonts, better execution) or **new look** (same content and structure, new visual system). If the task doesn't say and the two would give very different pages, ask one question with `ask_human`, both as choices, recommendation first, and end your turn.
2. Scan the code: framework, styling method (plain CSS, CSS modules, a utility framework and its version, CSS-in-JS), the token or theme file, pages, shared components. Work in that stack. Never migrate the framework or styling library, never rewrite from scratch.
3. Write the keep list. Unless the task says otherwise, none of these change:
   - URLs and route files.
   - Anchor ids anything links to (`#pricing`, also from other pages and docs).
   - Form field names, their order, `action`, `method`, required rules.
   - Nav labels and their order.
   - The logo file and how it's drawn.
   - Brand colors and fonts, when keeping the brand.
   - `<title>`, meta description, social tags.
   - `data-testid` and other selectors tests use; analytics attributes.
   - Behaviour: every handler, script and state that works today.
4. Run the project's test command once before changing anything, so you know what already failed.

## The audit

Walk every area. For each problem found, note file, line and the fix. Rate it: **high** (first screen, an AI tell from `frontend-design`, or broken), **medium** (seen on scroll), **low** (finish).

**Typography**
- Browser default font, or Inter on a page that isn't trust-first: a face chosen per `frontend-design`, or the brand's when keeping it.
- Headlines under 2.5rem on desktop (unless `design-directions` 13), or at default tracking: `clamp(2.5rem, 5vw, 4.5rem)`, tracking -0.02 to -0.04em, line-height 1 to 1.1.
- Body wider than 65ch: `max-width: 65ch`, line-height 1.6.
- Only 400 and 700: add 500 and 600 for quieter steps.
- Proportional numbers in tables or prices: `font-variant-numeric: tabular-nums`.
- All-caps subheads everywhere: sentence case. A lone last word in a heading: `text-wrap: balance`.

**Color and surfaces**
- Pure `#000` background: an off-black (`#0a0a0a`, `#121212`, a dark navy).
- An accent over 80% saturation: desaturate it. More than one accent: keep one.
- Warm and cool greys mixed: one grey family.
- Purple or blue "AI gradient": a neutral base and the one accent.
- Black low-opacity shadows, or light from two directions: layered, tinted shadows from one source (`visual-polish`).
- One dark section in a light page, or the reverse: one theme; a darker shade of the same palette for contrast.
- Empty, flat sections: real content or a real image first, texture only as `visual-polish` allows.

**Layout**
- Everything centered: offsets per the variance dial.
- Three equal feature cards: an asymmetric grid, two columns, or a list with hierarchy.
- `height: 100vh`: `min-height: 100dvh`. Flex percentage math: CSS grid.
- No max width: a 1200-1440px container.
- One radius on everything: concentric radii, smaller inside.
- Same top and bottom padding: bottom one step larger.
- Buttons at random heights in a card row, lists starting at different heights: subgrid, or `margin-top: auto` on the action.
- Centered by math but looking off: a 1-2px optical nudge.

**Interaction and states**
- No hover or pressed state: hover raises contrast, pressed is `translateY(1px)` or `scale(0.98)`.
- Instant state changes on occasional surfaces (menus, dialogs, disclosures): 150-250ms transitions on named properties. Frequent ones stay instant or 150ms or less (`motion-craft` section 1).
- No visible focus: a `:focus-visible` ring.
- A generic spinner: a skeleton shaped like the content.
- No empty or error state: a sentence and a next step; inline form errors, never `alert()`.
- Links to `#`: a real destination, or remove them.
- The nav hides where you are: `aria-current="page"` and a visible style.
- Animated `top`, `left`, `width`, `height`: `transform` and `opacity`.
- Anchor jumps: `scroll-behavior: smooth` inside `@media (prefers-reduced-motion: no-preference)`.

**Content** (keep real copy, fix what's broken)
- "John Doe", "Acme", lorem ipsum: real copy, or list it as a placeholder in the PR.
- Made-up round stats (`99.99%`): the project's real figure, or remove it. Never invent numbers, dates, names or quotes.
- Filler verbs (elevate, seamless, unleash), "Oops!", exclamation marks on success, passive voice: plain, active, calm.
- Title Case on every heading: sentence case, unless the brand's style guide says otherwise.

**Components**
- Every card a bordered, shadowed white box: drop the border or the shadow; cards only where elevation means something.
- Always a filled button beside a ghost one: a text link for the secondary.
- Pill "New" and "Beta" badges: a square badge or plain text.
- A three-card testimonial carousel with dots: one strong quote, or a wall of them.
- The recommended price tier marked only by height: color and a label.
- A modal for every small action: inline editing or an expanding section.
- A sun and moon switch as the only theme control: follow `prefers-color-scheme` first.
- A four-column footer link farm: main paths and legal links.
- Icons: the project's set at one stroke width; no rocket for "launch", no shield for "security". Never add an icon package; with no set, copy from `site-completeness`'s pack.
- Missing favicon, alt text, meta description, skip link, 404 page or legal links: add them if the task covers it, else list them under "Noticed but not touching".

**Code** (only in files you change)
- Div soup: `<nav>`, `<main>`, `<section>`, `<article>`.
- Inline styles beside classes: move them into the styling system.
- Fixed pixel widths: `max-width`, `rem`, `%`. `z-index: 9999`: a z-index scale.
- Commented-out code; imports of packages missing from the package file.

## Fix in this order

`frontend-design` sets the order. Inside each step, high items first.

1. Type: fonts, scale, weights, tracking.
2. Spacing and layout: container, rhythm, alignment.
3. Color and surfaces: one accent, one grey family, shadows.
4. Motion and states: hover, pressed, focus, transitions, loading, empty, error.
5. The hero.
6. Whole sections and components, only when the task says redesign, not restyle.

Run the project's tests after each step. A test that newly fails means you broke behaviour or a keep-list item: fix the code, never the test's selector.

Stop when the acceptance lines are met and no high item is left. Medium and low items you skip go in the PR body.

## If you're building

- Targeted edits over rewrites; one step per commit on your branch.
- Check the package file before importing anything. A new dependency needs the task's permission and a reason in the PR body.
- Put the audit in the `open_pull_request` body, in this shape:

```
Redesign audit
Kind: keep the brand
Kept: all URLs, anchors #pricing #faq, contact form fields (name, email, message), nav labels, logo, brand colors
Fixed, high: Inter everywhere, now Satoshi (src/styles/tokens.css:4); three equal cards, now a 2-column grid (src/pages/index.html:88)
Fixed, medium: card buttons aligned with subgrid (src/styles/plans.css:12)
Left: footer link farm, outside the task
Stopped after: step 4, acceptance met
Not checked in a browser.
```

## If you're reviewing (read-only)

You read; you never edit or run anything that changes files.

1. Find the keep list in the PR body. No keep list is a `required` finding.
2. Check each item against the diff:
   - Routes: no route file renamed, moved or deleted.
   - Anchors: for each `id` the diff removes or renames, search the repo for links to it.
   - Forms: field names, order, `action`, `method` and required rules unchanged.
   - Nav labels and order unchanged. Logo file untouched and still used.
   - Keeping the brand: color and font tokens unchanged.
   - Test selectors, analytics attributes, `<title>` and meta description still there.
3. Each break the task didn't ask for is `required`, axis `correctness`, with file, line and a fix (restore it, or add a redirect).
4. Also check: no framework or styling-library switch, no unexplained dependency, every "fixed" audit line has a matching diff, and `frontend-design`'s rules hold. A pure taste disagreement is `optional`.
5. In `summary`, say the result was not checked in a browser.

## Red flags

- "Cleaner" new URLs, anchor ids or form field names.
- A rewrite from scratch, or a new framework or styling library.
- Invented stats, testimonials or dates filling a redesigned section.
- Step 6 work on a restyle task.
- A failing test "fixed" by changing its selector.

## Done when

- **Builder:** the PR body has the audit block, the tests that passed before still pass, and every keep-list item is unchanged in the diff.
- **Reviewer:** `submit_review` names every keep-list break with file, line and fix, says what wasn't verified, and has at least one `doneWell`.
