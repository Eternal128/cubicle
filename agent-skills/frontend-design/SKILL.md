---
name: frontend-design
description: Gives a page real design taste. Reads the kind of page and its audience, picks one deliberate visual direction, builds a small design system, and takes out the patterns that make AI pages look templated. Use when you are the frontend builder and the task builds or restyles a page people look at (landing, portfolio, marketing, about, a product's home page), or the project has no design system yet.
---

# Frontend Design

> Cubicle's edition of `design-taste-frontend` from Leonxlnx/taste-skill (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `frontend-ui-engineering` still applies (structure, states, tests). This skill decides how the page looks.

## When to use

- A page people judge by its look: landing, portfolio, marketing, about, a docs or product home page.
- The project has no tokens or theme yet: you set the system.
- The project has a design system: keep it. Use this skill only to remove AI tells and sharpen hierarchy inside it. Never recreate an official system (Material, GOV.UK, Primer) by hand, and never take its tokens and override most of them.
- Not for dashboards, data tables, admin screens or multi-step forms. Apply it only to a page's marketing parts.

## 1. Read the brief before you design

Read first:

1. Page kind: landing (SaaS, consumer, agency, event), portfolio (developer, designer, studio), editorial, or redesign.
2. Words in the task: minimal, calm, playful, premium, editorial, bold, trust-first.
3. References it names: take structure and hierarchy from them, never branding, text or imagery.
4. Audience: a recruiter, a technical buyer, a shopper. The audience picks the look.
5. What exists: logo, colors, fonts, photos. They are starting material.
6. Quiet constraints: public sector, health, money, kids, accessibility-first. They beat style.

Write one line and put it first in the PR body: "Design read: <page kind> for <audience>, in a <vibe> language, leaning toward <aesthetic>." For example: "Design read: designer portfolio for hiring managers, calm and editorial, leaning toward large sans type."

Then load `cubicle:design-directions`, pick one of its directions on purpose, and name it on the next line. The direction sets your fonts, palette and shape; the rules below still apply.

If two readings give very different pages and the task doesn't settle it, ask one question with `ask_human`, with choices, and end your turn. If you can infer it, don't ask.

## 2. Set three dials

Variance (1 symmetric, 10 asymmetric), motion (1 still, 10 cinematic), density (1 gallery, 10 cockpit). Start from the row that fits and put the values in the PR body.

| Page | Variance | Motion | Density |
|---|---|---|---|
| Landing, mainstream SaaS | 7 | 6 | 4 |
| Landing, agency or creative | 9 | 8 | 3 |
| Premium consumer | 7 | 6 | 3 |
| Portfolio, designer or studio | 8 | 7 | 3 |
| Portfolio, developer | 6 | 5 | 4 |
| Local business, club, café, venue | 6 | 5 | 4 |
| Editorial, blog, or "minimal and calm" | 5-6 | 3-4 | 2-3 |
| Public sector, trust-first | 3 | 3 | 5 |
| Redesign that keeps the brand | as now | +1 | as now |

- Variance 1-3: symmetric grid, centered. 4-7: offsets, mixed image ratios, left-aligned headings. 8-10: asymmetric tracks (`grid-template-columns: 2fr 1fr 1fr`), large empty zones. Above 3, every layout drops to one column under 768px, written in the same block.
- Motion 3 is the floor for every page: links, buttons and nav items ease their hover and press, and the hero has one entrance (fade and rise 16-24px, 500-700ms, its parts staggered 60-100ms). Below 3 only when the brief asks for a still page. 4-7: also reveals on two or three key sections, with `cubic-bezier(0.16, 1, 0.3, 1)`. 8-10: scroll-driven reveals and pinned sections.
- Density 1-3: section padding about 8-12rem. 4-7: 4-6rem. 8-10: tight, lines instead of cards, numbers in a mono face.

## 3. Build the system first

Before markup, write the tokens (CSS custom properties, or the project's theme).

- **Type.** One display face and one text face, or one family in two weights, chosen for this page: Geist, Satoshi, Cabinet Grotesk, General Sans, Switzer, Outfit. Inter only when the task asks for neutral or the page is trust-first. No serif by default: only when the brand names one or the page is truly editorial, luxury or heritage, and then not Fraunces or Instrument Serif. Emphasis in a headline is italic or bold of the same family, never a second family. Load fonts the way the project does. If it has none and can't hold font files, a web font `<link>` with `display=swap` is fine: say so in the PR body.
- **Scale.** Headlines with `clamp()`, about 2.5rem to 4.5rem, tracking -0.02em to -0.04em, line-height 1 to 1.1 (at least 1.1 when an italic word has a descender). Body 1rem to 1.125rem, line-height 1.6, `max-width: 65ch`. Hierarchy comes from weight and color as much as size.
- **Color.** A neutral base (zinc, stone, slate, or an off-white and off-black) plus exactly one accent (or none, if the direction has none), under 80% saturation, used the same way on every section. Status colors are not accents. No pure `#000` or `#fff`. No AI purple or blue glow unless the brand is purple. Premium-consumer pages avoid the default cream and brass (`#f5f1ea`, `#b08947`): try cold silver, forest with amber, or terracotta with slate.
- **Shape.** One radius system for the page: sharp (0-4px), one radius per role (control, card, image) from the direction, nested concentrically, or pill buttons with a written rule for cards and inputs. Shadows tinted toward the background, never pure black.
- **Themes.** Light and dark from the start, following `prefers-color-scheme`, with the same hierarchy in both. One theme for the whole page: no section flips to the other mode.

## 4. Compose the page

**Hero**
- Fits the first screen: headline at most 2 lines on desktop, subtext at most 20 words, buttons visible without scrolling, top padding at most 6rem.
- At most 4 text elements: one small label or none, headline, subtext, one button pair (a primary and a secondary). Trust logos, taglines and feature bullets go in the next section.
- Not centered when variance is above 4: split, text left and image right, or asymmetric space. Centered suits a manifesto page.
- A real visual, not text over a gradient blob. With no photo, the plan's bold move is the visual (a labelled example from the subject, drawn large), or type that holds the screen. Never half a screen empty. Full height is `min-height: 100dvh`, never `100vh`.
- Nav on one line at 1024px, 64-80px tall.

**Sections**
- Each layout family (card row, split text and image, full-width quote, bento, list) appears once. Eight sections use at least four families. At most two image-and-text splits in a row.
- No row of three equal feature cards. Use an asymmetric grid, two columns, a bento with exactly as many cells as items, or a list with real hierarchy.
- Small uppercase labels above headings: at most one per three sections, counting the hero.
- One message per heading: headline, then body below it. No small paragraph floating beside a big headline.
- Cards only when elevation means something; otherwise group with space or one divider. Grids need variety in two or three cells (an image, a tint), not all plain text tiles.
- Default shape: a headline of 8 words or fewer, a paragraph of 25 or fewer, one visual or one button. More than five items: a grid, tabs or grouped columns, not a long divided list.

**Images.** Use the project's images. If it has none and the task allows external images, use `https://picsum.photos/seed/<words-for-the-spot>/<w>/<h>` with real alt text and width and height set, and list each one in the PR body as needing a real image. If external images aren't allowed, leave a labelled slot (`<!-- hero photo, 1600x1200 -->`) and list it. Never fake a screenshot or product UI out of divs. Never hand-draw illustrations or icon paths: use the project's icon set, or none.

**Buttons and forms.** One label per intent on the whole page (not "Get in touch" here and "Let's talk" there). Labels of 1-3 words that fit on one line at desktop. Every button, field, placeholder and focus ring passes contrast in both themes: 4.5:1 for text, 3:1 for large text and borders. Labels above inputs, errors below, never a placeholder as the label. Pressed buttons move (`transform: translateY(1px)` or `scale(0.98)`).

## 5. Motion with a reason

- Each animation says something: hierarchy, sequence, feedback or a change of state. "It looks nice" is not a reason; drop it.
- Animate `transform` and `opacity`; `color` or `background-color` only for hover and press (150ms or less); never layout, `box-shadow`, `filter` or `clip-path`. Use the project's motion library if it has one, otherwise CSS transitions, `IntersectionObserver` or CSS scroll-driven animation. Never a scroll event listener, never a new dependency.
- Above dial 4 the page really moves. If you can't build that well, set the dial to 3, never lower: a page with no motion reads as unfinished.
- An entrance is a CSS animation that ends visible. Nothing stays hidden until a script runs.
- At most one marquee. No endless loops on content people read.
- Under `@media (prefers-reduced-motion: reduce)`, entrances and reveals show at once; hover colour changes may stay.

## 6. Words

- Specific copy with real names, numbers and places. No "John Doe", "Acme", lorem ipsum, or made-up precise stats (`99.99%`) the task didn't give.
- No filler verbs: elevate, seamless, unleash, next-gen, revolutionize, supercharge.
- No em or en dashes in visible text. Use a period, comma, colon or hyphen.
- Re-read every visible string before you finish. Rewrite anything vague, cute or ungrammatical: plain beats clever.

## 7. AI tells to take out

Version tags in the hero (BETA). Numbered section labels (01 / Index). Scroll cues ("Scroll to explore"). Decorative colored dots. Pills or captions over photos, invented photo credits. Locale, clock or weather strips. Word strips under the hero ("Design. Build. Ship."). A middle dot as every separator. Neon glows, gradient text on headings, custom cursors. Hairline grids drawn for decoration. A rule under every row of a list. Grey-track progress bars as comparisons. Emoji in interface text unless the task is playful. Logo walls with a label under each logo. Static tags boxed like buttons. Poetic labels ("Field notes", "Quietly trusted by").

## Redesigns

Decide first: keep the brand, or a new look on the same content. Keep URLs, anchor ids, nav labels, form field names and order, and the logo unless the task says otherwise. Improve in this order and stop when it is enough: type, spacing, color, motion, hero, whole sections.

## Before you finish

No browser: read your markup and CSS as a checker would:

- Design read, direction and dials are in the PR body.
- One accent, one radius system, one theme per page, both themes defined.
- The hero fits: two-line headline, 20-word subtext, buttons visible, four text elements at most.
- No repeated layout family, no three equal cards, labels within one per three sections, bento cells equal to items.
- Contrast passes in both themes. No wrapping button labels, one label per intent.
- Every multi-column layout has its rule under 768px.
- No em or en dashes, no tells from section 7, every string re-read.
- Motion is at least dial 3 (hover and press eased, one hero entrance), has a reason, animates only what section 5 allows, and stops for reduced motion.
- Images are real or listed as placeholders. No div screenshots, no hand-drawn SVG.

If a line fails, fix it before `open_pull_request`.

## Done when

The `open_pull_request` body has, beside what `frontend-ui-engineering` asks: the design read, the direction, the dials, the fonts and palette and why, every placeholder image and any font loaded from the web, and a note that nothing was checked in a browser.
