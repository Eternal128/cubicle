---
name: style-recipes
description: Four deep recipes for a page that goes all the way into one style: premium utilitarian minimalism, industrial brutalism (Swiss print or telemetry terminal), soft structuralism and ethereal glass, and kinetic editorial. Each gives when it fits, the design-directions it deepens, free fonts, color tokens with hex values for both themes, shape, components, layout, motion in plain CSS, and its own bans. Use when you are the frontend builder and the design read or the task calls for one of these styles in full.
---

# Style Recipes

> Cubicle's edition of `minimalist-ui`, `industrial-brutalist-ui`, the vibe archetypes of `high-end-visual-design`, and `gpt-taste` from Leonxlnx/taste-skill (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `frontend-design` holds over every recipe; `visual-polish` adds the finish.

## When to use

- After the design read and direction, when the page should commit fully to one of these styles. A recipe deepens a direction from `design-directions`. Never mix two recipes.
- Put it in the PR body under the direction: "Recipe: <name>, <variant>, deepening direction <n>."

## Before you start

1. Take the recipe whole: type, tokens, shape, components, layout, motion.
2. Every recipe gives light and dark tokens for `prefers-color-scheme`. One theme per page: no section flips.
3. The text pairs below pass 4.5:1 and control borders 3:1. Change a hex and you recheck it.
4. A recipe's bans add to `frontend-design`'s AI tells; they never lift one.

## A. Premium utilitarian minimalism

**Fits** docs, workspace tools, writers, calm product pages. Deepens directions 1, 4, 13. Dials: variance 5-6, motion 3-4, density 3.
**Type** one sans in two weights (Geist, Switzer); Newsreader headings only when the page is truly editorial. Geist Mono or JetBrains Mono for keys and metadata. Headings tracking -0.02 to -0.04em, line-height 1.1. Body line-height 1.6.
**Color**

```css
/* light */ --bg: #F7F6F3; --surface: #FDFDFC; --ink: #2F3437; --ink-strong: #161512; --muted: #6F6E69; --line: #E6E5E1; --control: #8F8E89;
/* dark */  --bg: #191919; --surface: #202020; --ink: #E6E5E1; --ink-strong: #F7F6F3; --muted: #9B9A96; --line: #2E2E2C; --control: #7A7975;
```

Actions use ink, no hue. Washed pastels mark status tags only, in both themes (fill, text): red `#FDEBEC` `#9F2F2D`, blue `#E1F3FE` `#1F6C9F`, green `#EDF3EC` `#346538`, yellow `#FBF3DB` `#86622A`.
**Shape** buttons 4-6px, cards 8-12px, tags pill. Card borders `1px solid var(--line)`, inputs `var(--control)`. No shadow, or one under 0.05 opacity.
**Components** primary button `--ink-strong` fill, `--bg` text, hover `#333333` (dark: `--ink`), pressed `scale(0.98)`. Bento cells with line borders and 24-32px padding. FAQ without boxes: 24px between items, a plus that turns to minus. Shortcuts as `<kbd>`: line border, 4px radius, `--bg` fill, mono.
**Layout** content 56-64rem wide, sections 8-12rem apart, an asymmetric bento for features.
**Motion** key sections rise 12px with opacity over 600ms `var(--ease-out)`; list items staggered per `motion-craft` section 5 (gaps shrinking, capped at the fifth item). Card hover: a pseudo-element holding `0 2px 8px hsl(var(--shade) / 0.06)` (`visual-polish`'s tinted shade) fades from `opacity: 0` to 1 in 200ms.
**Bans** Inter, Roboto, Open Sans; gradients, neon, glass beyond a fixed nav; colored section backgrounds; pill cards or pill primary buttons; fake window chrome with three dots; line-sketch illustrations; emoji.

## B. Industrial brutalism

**Fits** data-heavy portfolios, research, engineering, archives. Deepens 3, 5, 9. Pick one variant: Swiss print (light first) or telemetry terminal (dark first). Dials: variance 8, motion 1-3, density 8 in data blocks.
**Type** display in Archivo 800-900 or Archivo Black, uppercase, tracking -0.03 to -0.04em, line-height 1 (caps have no descenders). Headlines keep `frontend-design`'s two-line hero, at most 6rem; the scale shock is one decorative figure per page, a real number (a year, a count) at `clamp(6rem, 18vw, 14rem)`, always `aria-hidden="true"` with the number also in the text. Data, nav, captions and table heads in JetBrains Mono, IBM Plex Mono or Space Mono, 14px, uppercase, tracking 0.05-0.1em, line-height 1.3.
**Color**

```css
/* Swiss print */ --bg: #F4F4F0; --ink: #12120E; --muted: #4A4A46; --accent: #D42A2A;
/* its dark */    --bg: #12120E; --ink: #F4F4F0; --muted: #A3A39E; --accent: #E8605A;
/* Telemetry */   --bg: #0A0C0B; --ink: #EAEAEA; --muted: #8A8A8A; --accent: #E8605A; --live: #5BE04A;
/* its light */   --bg: #EAE8E3; --ink: #121212; --muted: #55534E; --accent: #C42323;
```

Red is the only accent: one thick rule, a strike-through, the main action, one vital number. Text on red is `--bg`. `--live` is a status color, not an accent: one live status readout, never text.
**Shape** radius 0 everywhere. Borders 1-2px solid ink. Every rule separates content (direction 9), none decorates.
**Components** ruled cells without border math: the grid gets `gap: 1px; background: var(--ink)`, each cell `background: var(--bg)`. Data in `<table>`, `<dl>`, `<data>`, `<output>`, `<kbd>`. Buttons are flat ink rectangles with a mono uppercase label; hover inverts, pressed `translate(1px, 1px)`. Brackets on the main action only, hidden from screen readers: `.cta::before { content: "[ " / ""; }`.
**Layout** a strict 12-column grid. Dense data clusters beside big empty fields. Hero left-aligned.
**Texture** telemetry may put scanlines on `visual-polish`'s fixed grain layer: `repeating-linear-gradient(0deg, transparent 0 2px, rgb(0 0 0 / 0.1) 2px 4px)`. Photos `filter: grayscale(1) contrast(1.15)`.
**Motion** state changes snap: 0-100ms, `linear` or `steps(2)`. No parallax.
**Bans** any radius; gradients, soft shadows, glass; a second accent; both substrates on one page; serif type; fake telemetry strings (`REV 2.6`, `UNIT / D-01`); crosshairs, barcodes, registered marks as ornament; blinking cursors.

## C. Soft structuralism and ethereal glass

**Fits** consumer apps, health, AI and audio products, portfolios with one hero object. Soft structuralism (light first) deepens 10 and 12; ethereal glass (dark first) deepens 2 and 10. Dials: variance 7, motion 5-6, density 3.
**Type** soft structuralism: Cabinet Grotesk or General Sans 700 headlines, tracking -0.04em. Glass: Satoshi or Geist 500-600. Body in the same family.
**Color**

```css
/* Soft */       --bg: #EEF0F2; --surface: #FBFCFD; --ink: #15181C; --muted: #5B636D; --accent: #2F5BD8;
/* its dark */   --bg: #0E1013; --surface: #16191D; --ink: #E8EBEE; --muted: #9AA0A6; --accent: #7B97DD;
/* Glass */      --bg: #060708; --glass: rgb(255 255 255 / 0.04); --hairline: rgb(255 255 255 / 0.1); --ink: #ECEEF0; --muted: #9AA0A6; --accent: #3DD6A3;
/* its light */  --bg: #F3F5F4; --glass: rgb(255 255 255 / 0.6); --hairline: rgb(15 20 18 / 0.08); --ink: #0F1412; --muted: #58605C; --accent: #1A7F5E;
```

Button text: `#FBFCFD` on `#2F5BD8`, `#F3F5F4` on `#1A7F5E`, the dark `--bg` on `#7B97DD` and `#3DD6A3`. Glass atmosphere: two orbs, emerald `#1F8A70` and teal `#2B6F8F`, as `radial-gradient` at 20-25% on the fixed background layer. Never purple.
**Shape** pill buttons, 24-32px cards, 12px inputs, concentric nesting. Soft shadows: `visual-polish`'s `--shadow-2` at half opacity. Glass cards scroll, so they get fill, hairline and top highlight but no `backdrop-filter`; blur only on the fixed nav and overlays.
**Components** the double-bezel frame on the hero object and one featured card. A pill CTA whose arrow (only if the project's icon set has one) sits in a 32px circle and moves `translate(2px, -1px)` on hover. A floating pill nav; the mobile menu is a full-screen overlay, links entering 50ms apart.
**Layout** an asymmetric bento (an 8-column cell beside two stacked 4-column cells), or a cascade of overlapping cards at -2 and 3 degrees, flattened and stacked under 768px. Sections 8-12rem apart.
**Motion** large moves on `--ease-drawer` over 500-700ms; pressed `scale(0.98)`.
**Bans** purple or neon glows; blur on scrolling cards; hairlines above 12% white; the bezel on every card; gradient text.

## D. Kinetic editorial

**Fits** studios, agencies, portfolios and launches with strong real images. Deepens 6, 7, 8. Dials: variance 8-9, motion 7-9, density 2-3.
**Structure** (AIDA), each part a different layout family, 8-12rem apart: a one-line nav; Attention, the hero; Interest, a gapless bento of 3-5 cells; Desire, one scroll-linked section; Action, one large CTA, then a plain footer.
**Type** one of Satoshi, Cabinet Grotesk, Outfit, Geist. Hero h1 `clamp(2.75rem, 5vw, 4.5rem)` in a 64-72rem container. Two-line rule: the h1 is at most 2 lines on desktop (under about 60 characters at that width) and 4 at 375px. A tall wrapped heading means the container is too narrow.
**Color**

```css
/* light */ --bg: #EDEEEF; --ink: #0D0E10; --muted: #5A5E66; --accent: #B83E1B;
/* dark */  --bg: #0B0C0E; --ink: #EDEEEF; --muted: #9096A0; --accent: #E8805F;
```

Text on the accent is `--bg`.
**Hero** split with wide empty space, or the image overlapping the text block from the lower right. Centered only for a manifesto. A full-bleed image gets a wash, `radial-gradient(ellipse at 30% 40%, transparent, rgb(11 12 14 / 0.7))`; check text contrast on the lightest area behind it. No badges, pill tags or stats in the hero.
**Images** one treatment for all (`filter: grayscale(1) contrast(1.1)`). Hover inside an `overflow: clip` frame: `scale(1.05)` over 700ms `var(--ease-out)`. Once per page at most: a pill image inside the headline, 6rem by 2.5rem, `vertical-align: middle`, `alt=""`.
**Bento** `grid-auto-flow: dense`, and the spans fill the grid: the sum of each cell's columns times rows equals the grid's columns times rows.
**Motion** scroll-linked in CSS, no library:

```css
.pin { display: grid; grid-template-columns: 5fr 7fr; }
.pin h2 { position: sticky; top: 20vh; align-self: start; }
.stack > * { position: sticky; top: calc(10vh + var(--i) * 1.5rem); }
@supports (animation-timeline: view()) {
  .grow { animation: grow linear both; animation-timeline: view(); animation-range: entry 0% cover 40%; }
}
@keyframes grow { from { transform: scale(0.85); opacity: 0.4; } }
```

Without scroll timelines, an `IntersectionObserver` adds a class that runs a transition. Content is visible by default; only script hides it first. Clip the page with `overflow-x: clip`, not `hidden`, so sticky still works. At most two scroll-linked effects and one marquee per page. Reduced motion: all static and visible.
**Bans** GSAP, smooth-scroll or any new library; scroll listeners and scroll-jacking; section labels ("SECTION 01"); stamp badges on the hero; holes in the bento; horizontal accordions (they animate width); picking parts at random instead of for a reason.

## Red flags

- Two recipes on one page, or a recipe with no direction behind it.
- A hex changed with no contrast recheck.
- Dark tokens missing because the recipe is "light first".
- A recipe's look used to excuse one of `frontend-design`'s tells.

## Done when

The PR body names the recipe and variant, the direction it deepens, the fonts, both token sets, any hex you changed with its new ratio, and that nothing was checked in a browser.
