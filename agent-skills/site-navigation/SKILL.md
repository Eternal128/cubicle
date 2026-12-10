---
name: site-navigation
description: Designs a website's header and nav as part of the page, not leftover browser defaults - the site name as a wordmark, 3-5 links in the visitor's words, where you are, sticky or not, and a phone layout that never wraps onto ragged lines - with the markup, the menu button's behaviour and the checks a test can read. For the frontend builder when a page has a site header, and the reviewer when one changes. Use when you build, restyle or review a site's header, nav or menu.
---

# Site Navigation

> Cubicle's edition of the navigation rules in `design-taste-frontend`, `high-end-visual-design` and `redesign-existing-projects` from Leonxlnx/taste-skill (MIT), with the menu behaviour written out. Your brief's rules come first: if this skill and your brief disagree, follow the brief. `frontend-design` and `design-directions` pick the look; this skill makes the nav carry it.

## When to use

- You build or restyle a page that has a site header or nav, even if the task only names the hero.
- You review a change to one.

## The nav is part of the design

The failure this skill exists for: a styled hero under a nav of tiny, underlined, default-blue links. The nav is the first thing on every page. Design it in the same pass as the hero, from the same direction, and name it in the design plan.

- **The site name is a wordmark.** Set it in the display face, or a heavy weight of the body face, at 18-24px, and make it the link home (`/`, or `#top` on a one-page site). Never a plain `<p>` at body size. Use the logo file if the project has one.
- **Links look chosen.** 15-17px, weight 500-600 or the direction's label style (uppercase with tracking only if the direction says so). No underline at rest: show hover and the current page with an underline offset 4-6px, a 2px bar or a weight change, never colour alone. Contrast at least 4.5:1 on the header's own background, checked in both themes.
- **One action, at most.** The primary action (Join, Book, Order) may be a button at the right end. It is the hero's primary action with the same words, never a second call to action with the same intent.
- **The header belongs to the page.** A surface, a hairline or the direction's divider separates it from what follows; its height and side padding match the page grid. Nothing decorative inside it: no status dots, no icon before every link, no city, time or weather strip.

## What goes in it

- 3-5 links. The wordmark is home, so no "Home" link.
- Labels are what the visitor will find, in one or two of their words: "Swims", "Tides", "Join", "Work", "Prices". Not "About Us", "Services", "Solutions" or "Resources". In a redesign, keep the labels and order (`redesign-audit`'s keep list) and restyle them.
- Order by what visitors come for most. The action goes last.
- On a one-page site, every link points at a section id that exists, in page order.
- Mark where the visitor is: `aria-current="page"` on the link to the current page, with the visible style above. A one-page site may mark the section in view with `aria-current="true"`; if it does, update it from `IntersectionObserver`, not a scroll listener.

## Pick a layout from the direction

| Layout | Fits | Note |
|---|---|---|
| Bar: wordmark left, links right | Most sites | Full width, 56-72px tall |
| Masthead: wordmark centred and large, links in a row below | Editorial, restaurants, clubs, newspapers | Still one row of links |
| Floating pill: `width: max-content`, centred, 12-20px below the top, with its own surface | Soft and premium directions | Never on dense or utilitarian sites |
| Part of the subject: an enamel sign, a ticket strip, a tab row | Place-sign and object directions | Every rule here still applies |
| Sidebar | Docs and apps with eight or more sections | Not for marketing pages |

At 1024px the links sit on one line and the header is at most 80px tall. If they don't fit, shorten labels or drop one; don't wrap.

## Sticky or not

- Sticky only when people move between sections of a long page (docs, a long one-pager, a shop). A short page keeps a static header.
- A sticky header is at most 64px, on a solid or near-solid surface so text never shows through, with its z-index from the page's scale.
- It never hides what it points at: `scroll-padding-top` on `html` equal to its height, so an anchor's heading lands below it and a focused field is never covered.
- Hiding on scroll down and showing on scroll up is optional; under `prefers-reduced-motion: reduce` it just stays.

## On a phone

Decide at 360px wide, the width most builders never look at.

1. **If everything fits, show it.** The wordmark and every link on one line at 360px, each link at least 44px tall: no menu needed. Three short links usually fit; shorten labels before reaching for a menu.
2. **Otherwise, one menu button.** A `<button>` with the word "Menu" visible (an icon beside it is fine), `aria-expanded` and `aria-controls`. It opens a panel under the header or over the page, with links at 18-24px and at least 48px apart, the action last.
   - It closes on Escape (focus goes back to the button), on choosing a link, on a tap outside, and when the window grows past the breakpoint.
   - While a full-screen panel is open, the page behind doesn't scroll.
   - Without JavaScript the links are still there: render them visible and let the script fold them into the menu.

Never on a phone: links wrapping onto two or three ragged lines; a sideways-scrolling row with no visible cue; a menu that opens on hover only; a hamburger on desktop when the links fit.

## Markup

```html
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  <a class="wordmark" href="/">Harbour Dippers</a>
  <nav aria-label="Main">
    <ul role="list">
      <li><a href="/swims" aria-current="page">Swims</a></li>
      <li><a href="/tides">Tides</a></li>
      <li><a class="nav-action" href="/join">Join</a></li>
    </ul>
  </nav>
</header>
<main id="main">
```

- The skip link comes first, hidden until focused.
- One `<nav aria-label="Main">`. A footer nav gets its own label ("Footer").
- Links are `<a href>`. A `<button>` only opens or closes the menu.
- Avoid dropdowns on a site with five links or fewer. If one is needed, it is a disclosure button opened by click or Enter, not hover, and never `role="menu"`.

## Check before you hand over

Builders have no browser, so put what a test can read in a test, and the rest in a "Human check:" line.

| Check | How |
|---|---|
| 3-5 links, no "Home", each anchor's id exists | A test reads the markup |
| `aria-current` on the current page's link | A test, per page |
| One `<nav aria-label="Main">`, skip link first, `<main id>` it points to | A test |
| `scroll-padding-top` equals the header height when it's sticky | A test reads the CSS |
| Link size, weight and contrast in both themes | A test reads the tokens, or `craft-floor`'s contrast check |
| At 360px: one line or a menu, no wrap, no sideways scroll | Human check, unless the project runs a browser test |
| The menu opens, closes on Escape, and focus returns | A DOM test where the project has one; otherwise a human check |

In the PR, say which layout you picked and why it fits the direction, and what the nav does at 360px.

## Reviewing a nav

Flag as `required`: links that wrap or overflow at 360px, a menu that can't be closed by keyboard, a link that is a `<button>` or `<div>`, a sticky header that covers anchor targets. Flag as `optional`: default-looking links under a designed page, "Home" beside a wordmark, vague labels, no current-page mark.
