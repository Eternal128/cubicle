---
name: interface-craft
description: Gives the concrete rules that make a web UI feel finished: focus, hit targets, forms, loading and optimistic states, URL state, motion mechanics, layout, type details and theming. For the frontend builder (apply while building) and the accessibility auditor and code reviewer (check from code, each finding with file and line). Use when a task builds, changes or reviews a component, form, page or interaction.
---

# Interface Craft

> Cubicle's edition of the Web Interface Guidelines (`README.md`, `AGENTS.md`) from vercel-labs/web-interface-guidelines (MIT), with the review method of `web-design-guidelines` from vercel-labs/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- You're the frontend builder and the task adds or changes a component, form, page, interaction or animation.
- You're the accessibility auditor or the code reviewer and the diff touches UI.
- `frontend-ui-engineering` sets structure and states, `visual-polish` the finish, `accessibility-engineering` the WCAG mapping. This skill adds the small mechanics they don't list.

## Before you start

1. `get_my_task`: note each acceptance line that names an interaction.
2. Read how the project already does focus rings, buttons, fields, toasts, routing, dates and motion tokens. Reuse those parts.

## The rules

**Keyboard and focus**
- Every flow works by keyboard; widgets follow their WAI-ARIA Authoring Practices pattern.
- Focus rings on `:focus-visible`, not `:focus`, so clicks don't flash a ring. A grouped control (field plus button) gets `:focus-within`.
- Never `outline: none` without a visible replacement.
- Sticky headers and banners never cover the focused element: `scroll-padding-top` on `html` equal to the header height.
- Dialogs trap focus, close on Escape and return focus to their trigger.
- Autofocus only on desktop with one primary input, rarely on mobile.

**Targets and touch**
- Hit target at least 24x24px. A smaller visual (a 16px icon) gets a bigger hit area through padding or a pseudo-element. On touch, `@media (pointer: coarse)`, aim for 44x44px.
- A checkbox or radio and its label are one hit target. If it looks clickable, it is; static tags don't wear button borders.
- `touch-action: manipulation` on controls. Set `-webkit-tap-highlight-color` on purpose (transparent, plus your own `:active` style).
- Inputs at least 16px font on mobile, so iOS doesn't zoom on focus. Never disable zoom: no `user-scalable=no`, no `maximum-scale=1`.
- Modals and drawers: `overscroll-behavior: contain`.
- While dragging: `user-select: none` and `inert` on the dragged element. Every drag, swipe or pinch has a click and keyboard alternative unless the gesture is essential.
- Tooltips: delay the first in a group; its neighbours then open instantly.

**Forms**
- Every control has a `<label>` that focuses it on click, or an accessible name.
- Enter submits from a focused text input (the only one, or the last). In a `<textarea>`, Enter adds a line and Cmd/Ctrl+Enter submits.
- Submit stays enabled until the request starts; an incomplete form may submit, to show what's missing. In flight: disabled, spinner, same label, and an idempotency key so a double submit can't run twice.
- Don't block keystrokes or paste: accept, then explain. On a failed submit, show each error by its field and focus the first.
- `autocomplete` and a meaningful `name` on every field. Right `type` and `inputmode` (`email`, `tel`, `url`, `inputmode="numeric"` for codes). `spellcheck="false"` on emails, codes and usernames.
- Placeholders show an example (`+1 (555) 014-2387`) or end with an ellipsis (`Search projects…`). Never the only label.
- Trim values before validating: text expansion adds trailing spaces.
- One-time codes use `autocomplete="one-time-code"`; non-auth fields avoid names like `password`.
- Warn before leaving with unsaved changes (`beforeunload` or the router's guard).
- Native `<select>`: set `background-color` and `color`, or Windows dark mode goes unreadable.

**State, navigation, feedback**
- The URL is state: filters, tabs, sort, pagination and open panels live in the query string so refresh, share and Back work.
- Navigation is `<a href>` or the router's link, so Cmd/Ctrl-click and middle-click work. Never a `<button>` or `<div>` that navigates.
- Back and Forward restore scroll position.
- Show a spinner or skeleton only after 150-300ms, then keep it at least 300-500ms, so fast responses don't flicker. Skeletons match the final layout.
- Loading buttons keep their label and add a spinner. Loading and follow-up labels end with "…": "Saving…", "Rename…".
- Optimistic updates when success is likely; on failure, roll back and say so.
- Destructive actions confirm or offer an Undo window. Never immediate.
- Toasts and inline validation use a polite live region (`aria-live="polite"`).
- Mutations aim for under 500ms; slower ones show progress.
- No dead ends: every empty, error and not-found state offers a next step.

**Motion mechanics**
- Never `transition: all`. Name the properties: `transition: transform 200ms var(--ease-out), opacity 200ms var(--ease-out)`.
- Animate `transform` and `opacity` (hover and press may change color), not `top`, `left`, `width` or `height`.
- CSS first, then the Web Animations API, then a library the project already has.
- Honor `prefers-reduced-motion` with a reduced variant (a fade, no travel) or none.
- Interruptible: hover and toggles use transitions, which reverse from where they are, not keyframes that must finish.
- `transform-origin` where the motion starts: a menu grows from its trigger.
- Ease-out to enter and leave, ease-in-out to move on screen, linear only for progress and spinners.
- Autoplay only for muted, non-essential loops. Motion longer than 5 seconds beside other content gets pause, stop or hide.
- SVG: animate a `<g>` with `transform-box: fill-box; transform-origin: center`. Scale a wrapper, not a text node, or text blurs.

**Layout**
- Every element aligns to a grid, baseline, edge or optical center on purpose. Nudge 1px where the eye beats the math: a play icon in a circle, an icon beside text.
- An icon beside text matches its weight: a thin icon next to medium text needs a heavier stroke.
- Flex and grid do layout. No measuring in JS, no `getBoundingClientRect` during render.
- Full-bleed layouts respect `env(safe-area-inset-*)`. Full height is `min-height: 100dvh`.
- Text handles short, average and very long strings (`overflow-wrap: anywhere`, `text-overflow: ellipsis`, `line-clamp`). A truncating flex child needs `min-width: 0`. Empty strings and lists get a designed state.
- `scroll-margin-top` on headings that are link targets.

**Content and type**
- The ellipsis character "…", not three periods. Curly quotes (“ ” ’) in visible text.
- `text-wrap: balance` on headings, `text-wrap: pretty` on paragraphs.
- `font-variant-numeric: tabular-nums` where numbers are compared: tables, prices, counters, timers.
- Non-breaking space in `10&nbsp;MB` and `⌘&nbsp;K`.
- Dates, numbers and money through `Intl.DateTimeFormat` and `Intl.NumberFormat`. Language from `navigator.languages` or `Accept-Language`, never IP.
- `translate="no"` on brand names, code and identifiers.
- Status never by color alone. Icon-only buttons get an `aria-label`.
- `<title>` matches the page. Headings in order, a skip link first. Inline help before tooltips.

**Theming**
- `color-scheme: light dark` on `html` (or `dark` for a dark-only page), so scrollbars and controls match.
- `<meta name="theme-color">` matches the background, one per scheme with `media`.
- Hover, active and focus raise contrast over rest, never lower it.

**Performance you can see**
- `<img>` has `width` and `height` or an `aspect-ratio`. Above the fold `fetchpriority="high"`, below `loading="lazy"`.
- Critical fonts preloaded with `font-display: swap`; `<link rel="preconnect">` to a font or asset host.
- Lists over about 50 rows: the project's virtualizer, or `content-visibility: auto`.
- Loops are `<video autoplay muted loop playsinline>` with a still fallback, not a GIF.
- Server rendering: an input with `value` has a change handler or uses `defaultValue`.

## If you're building

- Apply the rules as you write, not as a pass at the end.
- Test each behaviour the way the project tests UI: Enter submits, the first error gets focus, Escape closes and focus returns, a filter change updates the URL.
- In the PR body, list what you checked only by reading: focus visibility, motion, touch size.

## If you're reviewing (read-only)

You read; you never edit or run anything that changes files.

1. Read the diff, then each UI file it touches, and search them for these patterns:

   | Look for | Rule |
   |---|---|
   | `outline: none` or `outline: 0` with no `:focus-visible` style | Visible focus |
   | `transition: all`, or transitions on `top`, `left`, `width`, `height` | Name properties, transform and opacity |
   | Keyframes or transitions with no `prefers-reduced-motion` rule | Reduced motion |
   | `user-scalable=no`, `maximum-scale=1` | Zoom |
   | A paste handler calling `preventDefault` | Paste |
   | A click handler on a `div` or `span`; a button that only navigates | Native elements, links are links |
   | `<img>` without size or `alt` | Layout shift, alt text |
   | A field without label, `name`, `autocomplete` or the right `type` | Forms |
   | Submit `disabled` while the form is invalid | Don't pre-disable |
   | Three periods in visible text | Ellipsis |
   | Hand-built date or number formats | `Intl` |
   | `autofocus` with no reason; `100vh` | Autofocus; `100dvh` |
   | Tabs, filters or pages kept only in component state | URL as state |
   | A dialog with no focus return or `overscroll-behavior: contain` | Modals |
   | Compared numbers without `tabular-nums` | Tabular numbers |

2. Each finding goes in `submit_review` with `file`, `line`, the broken rule in `issue` and the exact change in `fix` ("`transition: all 200ms` to `transition: transform 200ms, opacity 200ms`"). One finding per pattern per file, naming every line.
3. Severity and axis: keyboard can't reach or operate it is `critical`; zoom or paste blocked, or no visible focus, is `required`, or `critical` on a core flow; axis `accessibility`. Broken behaviour (Enter doesn't submit, Back loses state, double submit possible) is `required` or `optional`, axis `correctness`. Layout shift and long unvirtualized lists: axis `performance`. `transition: all` is `required`, axis `performance`. Finish (three periods, straight quotes) is `nit` or `optional`. 44px on touch is this skill's bar, not WCAG AA (24px): `optional` at most.
4. In `summary`, name what code can't show (focus over images, motion feel, real touch size) as not verified.
5. Problems already there get `outsideTask: true`.

## Red flags

- `transition: all` "because it's shorter".
- A `div` or `button` that navigates. A spinner that flashes for 50ms.
- Submit greyed out until the form is valid, with no message why.
- State a person would share, lost on refresh.
- "10MB" splitting across lines.
- Calling 44px an AA requirement.

## Done when

- **Builder:** the `open_pull_request` body names the tests that prove the behaviours and what was checked only by reading.
- **Checker:** `submit_review` has each finding's file, line, rule and fix, what wasn't verifiable in `summary`, and at least one `doneWell`.
