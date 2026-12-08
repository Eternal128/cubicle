---
name: visual-polish
description: Gives the finish layer that makes a page feel expensive, in plain CSS: one light source with layered, hue-tinted shadows, nested frames with concentric radii, a spacing rhythm with optical fixes and aligned card rows, finished buttons, inputs, nav and cards, named easing curves with durations, safe grain and glass, and performance guardrails. Use when you are the frontend builder, frontend-design has set the direction and tokens, and the page is one people judge by its look.
---

# Visual Polish

> Cubicle's edition of `high-end-visual-design` and `redesign-existing-projects` from Leonxlnx/taste-skill (MIT), with the Design rules of vercel-labs/web-interface-guidelines (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `frontend-design` sets the direction, type, color and dials. This skill finishes them and never overrides them.

## When to use

- The design read, direction, dials and tokens from `frontend-design` are set and the markup exists. Polish is the last layer.
- The project has a design system: use its shadow, radius and easing tokens, and apply only what it doesn't cover.
- Dashboards and dense tools get sections 3 and 4 only.

## Before you start

1. Re-read your direction. Polish follows it: a ruled spec sheet or fashion austerity gets almost no shadow, soft atmosphere gets the most.
2. Add the tokens below beside the design tokens (custom properties, or the project's theme).

## 1. Light and depth

- One light source, from above. Every shadow falls down; none sideways, none up.
- Two or three layers per shadow, a tight contact one and a soft ambient one, tinted with the background's hue. Never pure black.

```css
:root {
  --shade: 220 25% 15%; /* the background's hue, dark */
  --shadow-1: 0 1px 1px hsl(var(--shade) / 0.05), 0 2px 6px hsl(var(--shade) / 0.05);
  --shadow-2: 0 1px 2px hsl(var(--shade) / 0.06), 0 6px 16px hsl(var(--shade) / 0.07), 0 16px 40px hsl(var(--shade) / 0.06);
  --shadow-3: 0 2px 4px hsl(var(--shade) / 0.08), 0 16px 32px hsl(var(--shade) / 0.1), 0 40px 80px hsl(var(--shade) / 0.1);
}
```

- Level 1 for things you can click, 2 for menus and popovers, 3 for dialogs. Nothing at rest sits above level 1.
- Crisp edges: a shadow plus a translucent border, `1px solid hsl(var(--shade) / 0.08)`, not a solid grey.
- Dark themes: shadows barely show. Depth comes from surfaces getting lighter as they rise (about 7%, 10%, 13%, 16% lightness) and a hairline top highlight, `inset 0 1px 0 hsl(0 0% 100% / 0.06)`.
- On a tinted background, tint borders and secondary text toward the same hue.

## 2. Nested frames and radii

- Radii are concentric: inner radius = outer radius minus the padding between them. A 24px card with 8px padding holds a 16px image. Inner is never larger than outer.
- The double-bezel frame, a tray holding a plate, is for one or two objects per page (the hero product shot, the recommended plan), never every card. It needs a rounded radius system, not a sharp one.

```css
.bezel { padding: 8px; border-radius: 28px; background: hsl(var(--shade) / 0.04); box-shadow: inset 0 0 0 1px hsl(var(--shade) / 0.06); }
.bezel > .core { border-radius: calc(28px - 8px); background: var(--surface); box-shadow: inset 0 1px 0 hsl(0 0% 100% / 0.5), var(--shadow-1); }
```

In dark themes the core's highlight drops to 0.08.

## 3. Spacing rhythm

- One scale on a 4px base: 4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160, 192. Nothing off it.
- Section padding from the density dial: 1-3 is 8-12rem, 4-7 is 4-6rem, 8-10 is 2-3rem. Gaps inside a group are at most half the gap between groups.
- Container `max-width: 80rem; margin-inline: auto; padding-inline: clamp(1rem, 4vw, 3rem)`. Text at most 65ch.
- Optical fixes: a section's bottom padding one step above its top; a play triangle 1-2px right of center; a trailing icon 2px closer to its label.
- Cards side by side align title, price, list and button across the row. Each card spans the parent's rows:

```css
.plans { display: grid; gap: 24px; }
@media (min-width: 768px) { .plans { grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); } }
.plan { display: grid; grid-row: span 4; grid-template-rows: subgrid; }
```

Without subgrid, make each card a flex column and give its action `margin-top: auto`, so buttons share one baseline.

## 4. Components

**Buttons.** Heights from one scale (40, 44, 48px), side padding about half the height. Every state differs from rest:
- hover: background 4-6% darker in light, lighter in dark;
- active: `transform: translateY(1px)` or `scale(0.98)` in 100ms;
- focus-visible: a 2px accent ring at 2px offset;
- disabled: muted, `cursor: not-allowed`, label kept;
- loading: label kept, spinner added.

One filled primary per view; the secondary is an outline or a text link. On pill buttons a trailing arrow may sit in its own 28-32px circle flush with the right padding, and move 2px its way on hover, only if the project's icon set has an arrow; otherwise no arrow.

**Inputs.** 44px tall, 16px text, a 1px border at 3:1 contrast, the control radius, label above, help or error below, the button's focus ring. Errors add text or an icon, not only red.

**Nav.** 64-80px tall, the current page marked with `aria-current="page"` and a visible style. Soft directions may float a pill nav 16-24px below the top, `width: max-content`. On mobile, the menu icon's lines rotate into an X with transforms, the open menu's links enter 40-60ms apart, and focus moves into the menu.

**Cards.** Only when elevation means something: a clickable item or one object. Otherwise group with space or one divider. A clickable card lifts `translateY(-2px)` on hover in 200ms; its next shadow level sits on a pseudo-element whose `opacity` fades in.

## 5. Motion physics

Name three curves and use only these (`motion-craft` uses the same roles):

```css
:root {
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);      /* entering and leaving */
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1); /* moving on screen */
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);  /* sheets, drawers, menus */
}
```

| Change | Duration |
|---|---|
| Press, hover color | 100-150ms |
| Toggle, tooltip, small fade | 150-200ms |
| Menu, popover | 200-250ms |
| Drawer, dialog | 300-400ms |
| Section reveal | 500-800ms |

- Exits take about 75% of the entrance.
- Reveals travel 12-24px with opacity. No blur in reveals: it repaints every frame.
- Stagger per `motion-craft` section 5: 30-80ms, gaps shrinking down the group, the fifth item's delay for the rest.
- State changes use transitions so they reverse mid-way. `linear` only for progress, spinners and the one marquee.
- Motion still needs a reason (`frontend-design`): reveal key sections, not every section. Under `prefers-reduced-motion: reduce`, an opacity fade of 200ms or less may stay; drop travel and scale.

## 6. Texture and glass

- Grain only for warm, editorial or atmospheric directions, on one fixed layer that never scrolls or takes clicks:

```css
body::after { content: ""; position: fixed; inset: 0; z-index: var(--z-grain); pointer-events: none; opacity: 0.04; background-image: url("/noise.svg"); }
```

`noise.svg` is a small `feTurbulence` SVG (`baseFrequency="0.8"`, 2 octaves) saved in the project's assets. Keep opacity at 0.03-0.05.
- Glass: a translucent fill, `backdrop-filter: blur(16px) saturate(140%)`, a 1px inner border `inset 0 0 0 1px hsl(0 0% 100% / 0.1)`. Only on fixed or sticky parts (nav, overlay). Add a solid fallback in `@supports not (backdrop-filter: blur(1px))`, and check text contrast against the busiest content that can pass behind.
- Gradients: backgrounds only, low contrast, radial rather than a 45-degree fade. Never on text. If a fade to dark bands, use an image instead of a mask.

## 7. Performance guardrails

- Animate `transform` and `opacity` only; hover and press may change color (`frontend-design`).
- `will-change: transform` only while animating; remove it after.
- `backdrop-filter` and blur filters only on fixed or sticky elements, never on scrolling content.
- No scroll listeners: `IntersectionObserver` or CSS scroll-driven animation.
- z-index from a scale: `--z-sticky: 10; --z-dropdown: 20; --z-overlay: 30; --z-modal: 40; --z-toast: 50; --z-grain: 60`.

## If you're building

Polish in this order and stop when it's enough: alignment and spacing, button and input states, shadows and radii, motion, texture. `interface-craft` has the mechanics (focus, hit targets, `transition` lists).

## Red flags

- Black shadows, shadows from two directions, a shadow on everything.
- The double bezel on every card; an inner radius equal to its outer.
- `transition: all 700ms` on a button.
- Blur on a scrolling card grid; grain on a scrolling container.
- Every section fading up on scroll.
- A pill label above every heading: `frontend-design` allows one per three sections.
- Buttons at different heights across a row of cards.

## Done when

Read your CSS before `open_pull_request`:
- Shadows layered, tinted, falling one way, levels by meaning.
- Radii concentric, from one system.
- Spacing on the scale, card rows aligned.
- Every button has hover, active, focus-visible, disabled and loading styles.
- Curves named, durations from the table, reduced motion handled.
- Blur and grain only on fixed layers.

The PR body lists the shadow levels, curves and any texture, and says nothing was checked in a browser.
