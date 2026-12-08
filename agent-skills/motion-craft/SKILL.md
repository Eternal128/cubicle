---
name: motion-craft
description: Decides whether a UI change should move at all, builds the motion from fixed numbers (durations, named curves, origin, enter and exit, stagger caps, reduced motion) and removes motion that slows an interface down. For the frontend builder and the code reviewer (read-only, file and line). Use when a task adds, changes or reviews a transition, animation, stagger, hover or press effect, or an interface feels slow, over-animated or jumpy.
---

# Motion Craft

> Cubicle's edition of `emil-design-eng`, `animate` (and its RECIPES.md), `review-animations` (and its STANDARDS.md), `choreograph`, `animation-performance`, `remove-animations` and `fix-layout-shift` from emilkowalski/skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `frontend-design` sets how much a marketing page moves (its motion dial). This skill sets whether each motion exists and how it is built.

## When to use

- A task adds or changes any transition, keyframe, stagger, hover or press effect.
- You build a page people judge by its look: it gets at least `frontend-design`'s motion floor (hover and press eased, one hero entrance). Build that from the numbers here.
- An interface feels slow, busy, or jumps while it loads or updates.
- You are reviewing a diff that touches motion.

## Before you start

1. `get_my_task`: note any words about motion, speed or "feel".
2. Find what the project already has: curve and duration tokens (search for `--ease`, `--duration`), existing `@keyframes` and `prefers-reduced-motion` blocks. Reuse tokens; never add a parallel set.
3. Plain CSS first. Use a motion library only if `package.json` already has one; never add one.

## 1. Should it move at all?

| How often people see it | Decision |
|---|---|
| Keyboard-triggered, or 100+ times a day (shortcuts, command palette, tab switches, list rows, in-app route changes) | No animation |
| Tens of times a day (hover, list navigation, frequent toggles) | Near-imperceptible (opacity or color, 150ms or less) or none |
| Occasional (modals, drawers, toasts, popovers) | Standard animation |
| Rare or first time (onboarding, success, empty state) | Room for delight |

Then name its purpose in one word: feedback, spatial consistency, state indication, preventing a jarring change, or explanation (marketing and onboarding only). No word, no animation. Data people read or act on (tables, charts, numbers) does not animate on mount or refresh; it may animate a real change in value after a user action.

## 2. Properties and physics

- Animate `transform` and `opacity` only (hover and press may also change `color` or `background-color`, per `frontend-design`). Never `transition: all`: list the properties. Never animate `width`, `height`, `margin`, `padding`, `top`, `left`, `box-shadow`, `filter` or `clip-path`. For a shadow, fade the `opacity` of a pseudo-element that holds it. For an accordion, let the height snap and fade the content in.
- Never enter from `scale(0)`. Start at `scale(0.95)` with `opacity: 0` (tooltips 0.97, modals 0.96).
- Pressable elements: `transform: scale(0.97)` on `:active`, 160ms. Keep it within 0.95 to 0.98; `frontend-design`'s `translateY(1px)` or `scale(0.98)` also passes.
- `transform-origin` sits at the trigger for popovers, menus, dropdowns and tooltips (a menu opening below a left-aligned button uses `top left`). Modals are not anchored, so they stay `center`.
- `translateY(100%)` moves an element by its own height: prefer percentages to fixed pixels for drawers and toasts.
- Hover motion goes inside `@media (hover: hover) and (pointer: fine)`, because touch fires hover on tap.

## 3. Curves and durations

```css
:root {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);     /* enter, exit, most UI */
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1); /* moving on screen */
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);  /* drawers and sheets */
}
```

- Entering or exiting: ease-out. Moving or morphing on screen: ease-in-out. Hover color: `ease`. Constant motion (progress): `linear`. Default: ease-out.
- Never `ease-in` on UI: it delays the moment the user is watching. The built-in `ease-out` is too weak for deliberate motion; use the token. If the project or `frontend-design` already set a strong curve such as `cubic-bezier(0.16, 1, 0.3, 1)`, keep it.

| Element | Duration |
|---|---|
| Button press | 100-160ms |
| Tooltip, small popover | 125-200ms |
| Dropdown, select | 150-250ms |
| Modal, drawer, sheet | 200-500ms |
| Toast | 400ms, `ease` |
| Marketing, explanatory | Longer is fine |

UI motion stays under 300ms; modals, drawers, sheets and toasts are the only exceptions.

## 4. Enter, exit and interruption

- Exit is faster than enter (enter 250ms, exit 200ms) and leaves the way it came: a toast in from the bottom leaves through the bottom.
- Slow where the user decides, fast where the system answers: a hold-to-confirm fill (`scaleX` on an overlay) runs 2s `linear` while pressed and snaps back in 200ms ease-out on release.
- Tooltips wait before the first one opens; once one is open, neighbours open at once with `transition-duration: 0ms`.
- State changes that can fire twice in a second (toggles, toasts, open and close) use CSS transitions, which retarget from the current value. Keyframes restart from zero; keep them for one-shot entrances.
- Entry without JavaScript: `@starting-style { opacity: 0; transform: translateY(100%); }` in the element's rule; a `data-mounted` attribute is the fallback.
- Springs only when the project already has a motion library, and only for drag, gestures and interruptible motion: `{ type: "spring", duration: 0.5, bounce: 0.2 }`, bounce 0.1 to 0.3, none in plain UI.
- Per-frame values (drag, pointer follow) are written to the element's own `style.transform`. Never through a CSS variable on a parent (it recalculates every child) and never through component state (one render per frame).

## 5. Groups and stagger

- One entrance per container. If the panel slides in, its items are already there.
- Never stagger menus, dropdowns, command palettes, tabs or list rows people open daily.
- Product UI: 30-80ms between items, whole group done in about 300ms. Past the fifth item, give every item the fifth item's delay.
- Not uniform: gaps shrink down the group (0, 50, 90, 120ms), the lead moves furthest, decoration only fades. Order follows importance, then reading order.
- Marketing heroes seen once a visit may use 100-150ms steps on 500-600ms entrances.
- Use `animation-fill-mode: both` so delayed items don't flash their end state. Everything is clickable as soon as it is visible.
- Exits are simultaneous: no reverse stagger. An element that leaves goes `position: absolute` at its current spot first, so siblings close the gap while it fades.

## 6. Reduced motion and frame budget

- Every animation ships with its `@media (prefers-reduced-motion: reduce)` block: movement and delays go, an opacity fade of about 200ms may stay, groups appear together.
- A frame has 16.7ms at 60Hz, 8ms at 120Hz. CSS transitions and WAAPI (`element.animate()`) on transform and opacity can run off the main thread; `requestAnimationFrame` loops and library layout animations can't, so motion during navigation or loading belongs in CSS.
- `will-change: transform` only on an element that animates continuously or for longer than about 300ms, and removed when it stops. Never on `*` or a large container.

## 7. Removing motion and layout shift

When a task asks to calm an interface, or your gate in section 1 fails:

- Delete: keyboard-triggered motion, 100+ a day surfaces, data that re-animates on load, fade-in-on-scroll on every section, infinite pulses or glows on persistent elements, spinners and shimmer on work that resolves under 300ms.
- Reduce: hover scale or lift becomes a color or opacity change of 150ms or less; a slide on a frequent surface becomes a 150ms fade; over 300ms becomes 200-250ms; a long stagger becomes 30ms per item or one group fade.
- Before deleting, remove what depends on it: start states at `opacity: 0`, `transitionend` or `animationend` listeners, timers sized to a duration, focus moved in an animation callback, tests waiting on animation classes, and now-unused `@keyframes`. Never uninstall a motion library; propose it in the PR body.

Content that moves when the user did nothing is a layout shift. Fix the cause so the final size is known before content arrives; never fade or delay content to hide it:

- Changing labels (Save, Saving...) or a spinner swapped for text: stack every label in one `display: inline-grid` cell (`grid-area: 1 / 1`) and hide the inactive ones with `visibility: hidden`.
- Numbers that update: `font-variant-numeric: tabular-nums`. Bold on hover or selection: reserve the bold width with a hidden bold copy.
- A border that appears on hover or focus: a transparent border in every state.
- Error text that pushes the submit button: reserve one line under the field. Toasts are fixed overlays. Scroll lock that shifts the page: `scrollbar-gutter: stable` on `html`.

## If you're building

- Run section 1 before writing any motion. "This should not animate" is a valid result.
- Start from the existing tokens, then section 3's tables. Never invent a curve.
- In the `open_pull_request` body, one line per animation: trigger and frequency tier, purpose, properties, curve, duration, reduced-motion behavior. List what you removed or reduced and why.
- You have no browser. Say so, and name what a person should watch at 2-5x duration: a crossfade, a stagger that should read as one wave, a spring's bounce.

## If you're reviewing (read-only)

You read; you never edit or run anything. Search the diff for `transition`, `animation`, `@keyframes`, `will-change`, `:hover`, `requestAnimationFrame` and the motion library. Check each animation against sections 1 to 6, citing `file` and `line`.

- `required`: motion on a keyboard or 100+ a day action; `scale(0)`; `ease-in` on UI; `transition: all`; layout properties animated; movement with no reduced-motion block (a `frontend-design` rule, stricter than WCAG AA); stagger that blocks interaction.
- `optional`: UI over 300ms outside the exceptions; keyframes on a rapidly fired element; a trigger-anchored popover scaling from `center`; ungated hover motion; symmetric enter and exit; uniform or too-long stagger; parent and children both entering; live numbers without `tabular-nums`.
- `nit`: a value off the tables by a few milliseconds with the right curve.
- Axis: `performance` for properties, threads and `will-change`; `accessibility` for reduced motion and hover gating; `correctness` for the rest.
- Each `fix` takes the first move that works: delete it, reduce it, fix the curve, fix the origin, make it interruptible, move it to transform and opacity, add reduced motion. Quote the exact value from this skill.

## Red flags

- "It looks nice" as the reason for motion on a daily surface.
- A new motion dependency for a fade, or every section fading up on scroll.
- A fix for jumpy content that fades it in.
- Values from memory instead of the project's tokens or the tables above.

## Done when

- Every animation in the change passed section 1 and uses transform and opacity, a named curve, a duration from the table and a reduced-motion block.
- The PR body (builder) or `submit_review` (reviewer) names what still needs a person to watch.
