---
name: aria-patterns
description: A code-level screen-reader audit of interactive widgets. For each common widget (button, link, disclosure, accordion, dialog, menu, tabs, combobox, listbox, live region and toast, tooltip, form field with errors, table, carousel) it gives the role, accessible name, states, keys and focus rules from the WAI-ARIA Authoring Practices, what a screen reader should announce, and the bugs to search for. For the frontend builder and the accessibility auditor (read-only). Use when a change adds or alters a custom widget, ARIA attributes, focus handling or dynamic announcements.
---

# ARIA Patterns

> Cubicle's edition of `screen-reader-testing` and `wcag-audit-patterns` from the `accessibility-compliance` plugin and `accessibility-compliance` (with its `aria-patterns.md`) from the `ui-design` plugin, from wshobson/agents (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

`accessibility-engineering` covers WCAG 2.2 AA broadly (contrast, target size, reflow, severity table). This skill goes deep on widgets. Nobody here can run a screen reader, so you work out what one would announce from the role, name and state in the code, and mark the real check as manual.

## When to use

A diff adds or changes something interactive that isn't a plain native control: a custom dropdown, tabs, a modal, a toast, an autocomplete, a sortable table, or any `role=`, `aria-` or `tabindex` attribute.

## Before you start

1. `get_my_task`; read the component and every place that renders it.
2. Native first. `<button>`, `<a href>`, `<details>`, `<dialog>`, `<select>`, `<input type="checkbox">` and `<table>` come with role, name, state and keys. Custom ARIA must then match the pattern below exactly; wrong ARIA is worse than none.
3. **Accessible name order:** `aria-labelledby`, then `aria-label`, then the native label (`<label for>`, `alt`, `<legend>`, `<caption>`), then text content (buttons, links, tabs, options), then `title`. `aria-label` on a plain `div` or `span` with no role is ignored. The visible label must be part of the name (SC 2.5.3).

## The widgets

"Hears" is roughly what NVDA or VoiceOver says; wording differs by reader.

**Button.** `<button type="button">`. Name from text; icon-only needs `aria-label` and the icon `aria-hidden="true"`. Toggle: `aria-pressed`. Keys: Enter and Space. `disabled` drops it from the tab order; `aria-disabled="true"` keeps it focusable, so the handler must do nothing. Hears: "Mute, toggle button, not pressed".

**Link.** `<a href>` that goes somewhere. Enter only. An action with `href="#"` is a button. Opens a new tab: say so in the name. Current page: `aria-current="page"`. Hears: "Pricing, link".

**Disclosure.** A `<button aria-expanded aria-controls="panel-id">`; the panel uses `hidden` when shut. Enter and Space toggle; focus stays on the button. `<details><summary>` does all of this for free. Hears: "Shipping details, button, collapsed".

**Accordion.** Each header is a heading (`<h3>`) wrapping a disclosure button. Panel: `role="region"` with `aria-labelledby` the button, only when there are 6 panels or fewer. Up, Down, Home and End between headers are optional. Hears: "Returns, button, expanded, heading level 3".

**Dialog (modal).** Prefer `<dialog>` opened with `showModal()`: it makes the page behind inert and closes on Escape. Custom: `role="dialog"`, `aria-modal="true"`, `aria-labelledby` the title. On open, focus the first control, or the title (`tabindex="-1"`) when the content is long. Tab and Shift+Tab stay inside. Escape closes. On close, focus returns to the control that opened it. A confirm for a destructive act is `role="alertdialog"` with `aria-describedby` the message, focus on the safe button. Hears: "Delete project?, dialog".

**Menu button.** Only for app-style action lists, not site navigation (that's links in a disclosure). Button: `aria-haspopup="menu"`, `aria-expanded`, `aria-controls`. List: `role="menu"`, items `role="menuitem"` (or `menuitemcheckbox`, `menuitemradio` with `aria-checked`). Enter, Space or Down opens and focuses the first item; Up opens on the last. Inside: Up and Down move, Home and End jump, a letter jumps to the next match, Escape closes and refocuses the button, Tab closes. Roving tabindex: focused item `tabindex="0"`, the rest `-1`. Hears: "Actions, menu button, collapsed", then "Rename, menu item, 1 of 4".

**Tabs.** `role="tablist"` with a label; each `role="tab"` has `aria-selected` and `aria-controls`; each `role="tabpanel"` has `aria-labelledby` its tab, and `tabindex="0"` if it holds nothing focusable. Only the selected tab has `tabindex="0"`. Left and Right move (Up and Down with `aria-orientation="vertical"`), Home and End jump. Select on focus if panels show instantly; if a panel loads slowly, move focus only and select with Enter or Space. Tab leaves the tablist for the panel. Hears: "Reviews, tab, selected, 2 of 3".

**Combobox (autocomplete).** The input has `role="combobox"`, a visible `<label>`, `aria-expanded`, `aria-controls` the listbox, `aria-autocomplete="list"`, and `aria-activedescendant` set to the highlighted option's id. DOM focus stays in the input. Options are `role="option"`, the highlighted one `aria-selected="true"`. Down opens and moves, Up moves, Enter accepts, Escape closes (a second Escape may clear). Announce the result count in a polite status region ("5 results"). Hears: "Country, combo box, collapsed, edit text", then "France, 3 of 12".

**Listbox.** Prefer `<select>`. Custom: `role="listbox"` with a label, `role="option"` children with `aria-selected`; `aria-multiselectable="true"` for many. Up, Down, Home, End, type-ahead; Space toggles in a multi-select. Hears: "Sort by, list box, Newest, 1 of 3".

**Live region and toast.** The region is in the DOM, empty, from page load; then text goes in. `role="status"` (polite) for success and progress; `role="alert"` (assertive) only for errors that need action now. Add `aria-atomic="true"` to read the whole message. Never move focus to a toast. A toast with an action (Undo) can't vanish on a timer unless that action is reachable elsewhere (SC 2.2.1). Hears: "Saved" after current speech, no role named.

**Tooltip.** `role="tooltip"`; the trigger has `aria-describedby` its id. Opens on hover and on keyboard focus, stays while the pointer is over it, Escape hides it without moving focus (SC 1.4.13). It describes; it doesn't name. An icon button still needs its own `aria-label`. Never put needed content only in a tooltip: touch users can't hover. Hears: "Export, button, Downloads a CSV".

**Form field with errors.** `<label for>`; help and error text both in `aria-describedby` (space-separated ids); `required`; `aria-invalid="true"` only after it fails. Error text says how to fix it ("Enter a date like 31/12/2025"). On a failed submit, focus the first invalid field or an error summary (`tabindex="-1"`, linking to each field). Radio and checkbox groups sit in `<fieldset>` with `<legend>`. Hears: "Email, required, invalid entry, edit text, Enter an email like name@example.com".

**Table.** `<table>` with `<caption>` and `<th scope="col">` or `scope="row"`; never for layout. Sortable column: a button inside the `th`, and `aria-sort="ascending"` or `"descending"` on the sorted `th` only. `role="grid"` only when cells are navigated with arrows like a spreadsheet. Hears: "Price, column header, sorted ascending".

**Carousel.** Container: `role="region"`, `aria-roledescription="carousel"`, a label. Slide: `role="group"`, `aria-roledescription="slide"`, label "3 of 5". Previous and Next are buttons. If it rotates by itself: a pause button comes first, and rotation stops on hover and while focus is inside (SC 2.2.2). The slide wrapper is `aria-live="off"` while rotating and `"polite"` when the user drives it.

## Bugs to search for

Search the diff and changed files for these strings:

| Search | The bug | SC |
|---|---|---|
| `<div onClick`, `<span onClick` | Not focusable, no role, no keys | 2.1.1, 4.1.2 |
| `role="button"` | Needs `tabindex="0"` plus Enter and Space handlers | 2.1.1 |
| `href="#"`, `javascript:` | An action dressed as a link | 4.1.2 |
| `tabindex="` with 1 or more | Breaks focus order | 2.4.3 |
| `aria-hidden="true"` | On a focusable element or its parent: focus lands on silence | 4.1.2 |
| `aria-expanded="false"` as a fixed string | State that never changes | 4.1.2 |
| `aria-controls`, `aria-labelledby`, `aria-describedby` | Points at an id that doesn't exist, or a hard-coded id repeated in a list | 4.1.2 |
| `role="menu"` | Used for site navigation | 4.1.2 |
| `role="dialog"` | No label, no focus move in, no focus return | 2.4.3 |
| `role="status"`, `role="alert"`, `aria-live` | Region mounted together with its message, so it's often missed | 4.1.3 |
| `aria-selected` | On a role that doesn't take it (only option, tab, row, gridcell, treeitem, headers) | 4.1.2 |
| `placeholder=` | Used as the only label | 3.3.2 |
| `role="application"` | Turns off the reader's browse mode for the whole area | 4.1.2 |
| `title=` | The only name of a control (`optional`) | best practice (no SC) |

## If you're building

1. Use the native element. If you can't, implement the whole pattern above: role, name, every state, every key, focus in and out.
2. Generate ids per instance (for example React's `useId`), never hard-code them in a reused component.
3. Test it the way the project tests UI, querying by role and name (for example Testing Library's `getByRole("tab", { name: "Reviews", selected: true })`). Press each key in the pattern and assert focus and state. Assert focus returns to the opener after a dialog or menu closes.
4. In the PR body, list each widget, the pattern it follows, and "manual: check with NVDA + Firefox, VoiceOver + Safari on macOS and iOS, expect '...'" with the announcement from this skill.

## If you're auditing

You read; you never edit or run anything. Axis `accessibility`.

1. For each widget in the diff, name the pattern it claims (its role) or acts like (its behaviour). A `div` that opens a panel is a disclosure, role or no role.
2. Check the pattern row by row: role, name, states that change with the UI, each key, focus on open and close. A missing key or state is a finding with its SC.
3. Run the search table over the changed files.
4. Severity follows `accessibility-engineering`: a widget you can't reach or operate by keyboard, or a dialog that traps or loses focus, is `critical`; a missing name or state is `required`.
5. Write the expected announcement as manual: "manual: check with NVDA + Firefox, expect 'Reviews, tab, selected, 2 of 3'". Never call it verified.

## Red flags

- "I added `aria-label` everywhere." Labels don't add keys or states.
- ARIA copied from a blog with half the keys.
- Focus that goes to `body` when a dialog or menu closes.
- A live region that appears with its first message.
- `role` attributes on native elements that already have them (`<button role="button">`).

## Done when

- **Builder:** `open_pull_request` with role-and-key tests in `tested.commands` and each widget's manual screen-reader check listed in the body.
- **Auditor:** `submit_review` with each widget checked against its pattern, findings with SC, file, line and fix, the manual announcements listed, and a `doneWell`.
