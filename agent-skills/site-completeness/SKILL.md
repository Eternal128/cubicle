---
name: site-completeness
description: Makes a new website or page ship whole, not as a thin stub - the sections its kind of site needs, built only from true facts, pictures drawn from the subject, icons from a bundled pack, web fonts, a motion recipe, a real footer, the head tags, favicon, 404 and structured data, and calls to action that lead somewhere. For the frontend builder on any new site or page, and the reviewer checking one. Use when you build a site or page from scratch, or rebuild one whole.
---

# Site Completeness

> Cubicle's edition of the asset and quality-floor rules in `frontend-design` from anthropics/skills (Apache-2.0), with the motion numbers from emilkowalski/skills (MIT). The icons in `icons/` are from Lucide (ISC licence in `icons/LICENSE`). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `frontend-design` picks the look; this skill makes sure the site is all there.

## When to use

- A task builds a new site or page, or rebuilds one whole.
- You review one.

"Make the smallest change" means no changes the task doesn't need. It never means a thin page: a new site is only done when this skill's ship list holds.

## 1. Sections: what this kind of site needs

A home page has 7 to 10 sections, each with a job. Pick from the list for the site's kind, in about this order:

| Kind | Sections |
|---|---|
| Local business, club, café, venue | Hero with the next date or the main offer; what you get or what we do; how it works (real steps); when (hours, dates, a small calendar); where (address, transport, step-free access, a drawn map); people or the community; numbers that are facts; questions people ask; how to join, help or book; footer |
| Restaurant | Hero; menu as text (never a PDF); hours; booking; where; about; footer |
| Portfolio | Hero naming the work; 3 to 6 projects; one case study page per project (problem, process, result); about; contact |
| Product | Hero; how it works; features as a list or grid with real hierarchy; one picture of the product doing its job; pricing; questions; final call to action |
| Event | Hero with date and place; programme; speakers or acts; tickets; venue and travel; questions |

- **Only true facts.** Every section is built from the brief, the README or the code. Never invent testimonials, names, prices, ratings or numbers. When a section has no facts behind it, leave it out and say so in the PR, or ask for the facts with `ask_human`.
- **Use every fact you were given.** A README with hours, transport, prices and a list of what's fixed is four sections, not one paragraph.
- Questions people ask: write them from the facts (what can't you fix, do I need to book, what does it cost), never filler.

## 2. Pictures

A page with no pictures reads as unfinished. In this order:

1. The project's own images.
2. **SVG drawn from the subject's facts**. The first screen carries the biggest one, at least a third of it at 1280px, next to the headline so neither half is empty: the subject's own object (a lamp being mended, a sewing machine, a bike wheel) in 6 or more flat shapes in the token colours, with one detail that rewards a second look. A label or badge with a few letters is not a picture. Others: a simple map of the street and the hall from the address, a timetable or calendar strip, a diagram of the steps, a pattern from the place (tide lines, a sewing stitch, a bike chain), the object the site is about in flat shapes. Inline SVG, `role="img"` with a `<title>`, colours from the tokens, 2 to 4 per page.
3. If the task allows external images: `https://picsum.photos/seed/<words>/<w>/<h>` with width, height and alt, each listed in the PR as needing a real photo.
4. Otherwise a labelled slot (`<!-- photo: the hall on a Saturday, 1600x1000 -->`) with a styled frame, listed in the PR.

Never draw fake product screenshots, people, faces, logos of other brands or clip-art scenes. A drawn map is labelled "Not to scale" and links to a real map (`https://www.openstreetmap.org/search?query=<address>`).

## 3. Icons

Read each icon you need with the Read tool from this skill's base directory (`icons/<name>.svg`; shell commands can't reach it) and paste it inline. Use at least 4 on a site with facts to list: the hours, the address, the contact, each step of how it works. Never draw your own icon paths, add an icon package, or use emoji as icons. Keep the comment line `<!-- Lucide, ISC licence -->` once in the project and add Lucide to its notices or README.

- Inline, `aria-hidden="true"`, 20 to 24px, `stroke="currentColor"`, stroke width 1.75 to 2, one family.
- Beside a label that says the same thing (a clock by the hours, a map pin by the address, a phone by the number), in lists of facts and on buttons that leave the page (`arrow-up-right`). Not on every heading, not decoration.

The pack: accessibility anchor armchair arrow-down arrow-right arrow-up-right baby bike book-open briefcase bus cake-slice calendar calendar-days camera car-front check chevron-down chevron-right circle-check clipboard-list clock cloud-rain code coffee dog dollar-sign download droplets dumbbell euro external-link fish flower gem gift globe graduation-cap hammer hand-heart handshake heart house image info lamp laptop layers leaf list-checks mail map map-pin menu message-circle moon mountain music palette parking-meter pen-tool phone play pound-sterling quote recycle sailboat scissors search send shield-check shirt shopping-bag smartphone sprout star stethoscope sun tent thermometer ticket timer train-front trees triangle-alert user users utensils waves wind wrench x zap.

## 4. Fonts

Web fonts by default: two families at most, from Google Fonts, with `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>` and `display=swap`, and a system fallback with a similar width. System fonts only when the brief rules out web fonts or the direction is built on them. Say which in the PR.

## 5. Motion recipe

At least `frontend-design`'s floor; past it when the dial says so.

```css
:root { --ease-out: cubic-bezier(0.23, 1, 0.32, 1); --fast: 150ms; --base: 240ms; }
a, button, .card { transition: color var(--fast) ease, background-color var(--fast) ease, transform var(--base) var(--ease-out); }
.button:active { transform: scale(0.97); }
@media (hover: hover) and (pointer: fine) { .card:hover { transform: translateY(-2px); } }
@media (prefers-reduced-motion: no-preference) {
  .hero > * { animation: rise 600ms var(--ease-out) backwards; }
  .hero > :nth-child(2) { animation-delay: 70ms; } .hero > :nth-child(3) { animation-delay: 140ms; }
}
@supports (animation-timeline: view()) {
  @media (prefers-reduced-motion: no-preference) {
    .reveal { animation: reveal 1ms linear both; animation-timeline: view(); animation-range: entry 0% entry 70%; }
  }
}
@keyframes rise { from { opacity: 0; transform: translateY(16px); } }
@keyframes reveal { from { opacity: 0; transform: translateY(24px); } }
```

- No JavaScript needed: the reveal runs on scroll in CSS. Browsers without it, and visitors who turn motion off, see the content at once.
- `animation-timeline` comes after the `animation` shorthand, or the shorthand resets it.
- At dial 4 or more, `.reveal` goes on two or three key sections below the first screen (a numbers band, the steps, a gallery), never the hero, never every section.
- A site with several pages adds `@view-transition { navigation: auto; }` to every page.

## 6. Footer

Every site has one: the name, the facts people come back for (address, hours or next date, contact as `mailto:` and `tel:` links), the main links again, and a line for licences or credits. It uses the page's tokens and a surface of its own, never a lone grey line.

## 7. Ship list

In every page's `<head>`, and as files at the site root:

- `<html lang>`, `<meta charset>`, viewport, a unique `<title>` (60 characters or fewer, the page then the site) and `<meta name="description">` (155 or fewer).
- `<meta name="theme-color">` for each theme, matching the header.
- `favicon.svg` drawn from the wordmark (an initial or the site's shape in the accent) and `<link rel="icon" href="favicon.svg" type="image/svg+xml">`.
- Open Graph: `og:title`, `og:description`, `og:type`. `og:image` (1200x630 PNG or JPG) only when a real image exists; otherwise list it as needed in the PR.
- JSON-LD from true facts: `LocalBusiness` (or `CafeOrCoffeeShop`, `SportsClub`...) with `address` and `openingHoursSpecification`, `Event` per event with `startDate` and `location`, `Person` for a portfolio. Never a rating or review you were not given.
- `404.html` in the site's look, with the nav and a link home.
- `robots.txt` and `sitemap.xml` only when the site's address is known; otherwise say so in the PR.
- Paths that work from `file://` and from a server: relative links, no leading `/`.

## 8. Calls to action and forms

- Every button and link leads somewhere real: an id that exists, a `mailto:`, a `tel:`, a map, a page.
- A static site has no backend. A form either sends with `mailto:` and says so, or is marked as needing a form service, which is the human's call. Never show "Thanks, we'll be in touch" when nothing was sent.

## Check before you hand over

Put each in a test that reads the files:

| Check | Pass |
|---|---|
| Home page sections | 7 or more, or the PR names the facts that were missing |
| Pictures | At least 2, the largest on the first screen beside the headline |
| Icons | 4 or more from `icons/`, each beside a label, `aria-hidden` |
| Motion | Eased hover and press, one hero entrance, reveals on 2 or 3 sections at dial 4+, reduced motion handled |
| Footer | Present, with contact and the main links |
| Head | Title, description, theme-color, favicon, Open Graph, JSON-LD |
| Files | `favicon.svg`, `404.html` |
| Links | Every `href="#id"` has its id; no `href="#"` |

In the PR, list what was drawn, every placeholder, and every section left out for lack of facts.
