---
name: frontend-ui-engineering
description: Builds user-facing UI that fits the project's own stack, state approach and design tokens, handles every loading, empty and error state, and does not look AI-generated. Use when you are the frontend builder (or a generalist) and the task adds or changes a component, page, layout or UI state.
---

# Frontend UI Engineering

> Cubicle's edition of `frontend-ui-engineering` from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- The task adds or changes a component, page, layout, form or visible state.
- The task fixes a visual or interaction bug.
- Not for auditing someone else's UI: that is `accessibility-engineering`.

## Before you start

1. Read the task with `get_my_task`. Note every acceptance line and edge case.
2. Learn the project's stack from its files, not from habit:
   - Framework and component style: read two or three existing components near the one you will touch.
   - State: what does the project already use (local state, context, URL params, a store, a data-fetching library)? Use that. Never add a state library, CSS framework or UI kit the project does not already depend on.
   - Styling: find the token file or theme (CSS custom properties, a theme object, a config). Note the spacing scale, type scale, radii, colors and breakpoints.
   - Themes: does the project have light and dark (a `prefers-color-scheme` block, a `data-theme` attribute, a theme provider)? If yes, every new color must work in both.
3. Find the project's own test, type-check and lint commands in its package file or docs.
4. If the task builds or restyles a page people look at (landing, portfolio, marketing, about), or the project has no tokens or theme yet, load `cubicle:frontend-design` too. It sets the look: the design read, the type, color and layout system, and the full list of AI tells. Where it covers how the page looks, follow it.
5. Know your other design skills, and load each when its moment comes: `cubicle:interface-craft` for every component people use (forms, focus, states, content details); `cubicle:ui-stress-test` once a component renders data; `cubicle:motion-craft` before you add any animation; `cubicle:visual-polish` once the layout works; `cubicle:craft-floor` and `cubicle:design-review` as the last pass before `open_pull_request`. In React projects, `cubicle:react-composition` and `cubicle:react-performance`.

## Steps

1. **Fit the structure.** Put the component where similar ones live, named the way they are named. Keep it focused: one job per component, data fetching apart from presentation. Prefer composition (children, slots) over a growing list of config props. Split anything past about 200 lines.
2. **Pick the simplest state that works**, in this order: local state, lifted state (2-3 siblings), context (read-often, write-rarely things like theme or locale), URL state (filters, pagination, anything shareable), the project's existing server-data or store layer. Don't pass props through more than 3 levels that don't use them.
3. **Build every state.** For each view, decide and build:

   | State | What it needs |
   |---|---|
   | Loading | A skeleton or placeholder the same shape as the content; `aria-busy` or a `role="status"` label |
   | Empty | A sentence saying what is missing and the next action, never a blank area |
   | Error | What went wrong in plain words, plus a retry or a way out |
   | Success / filled | Real-length content: long names, many items, one item |
   | Partial / disabled / no permission | When the task or data can produce them |

4. **Use the tokens.** No raw hex values, no off-scale spacing (`13px`, `2.3rem`), no new font sizes. If a value you need is missing from the tokens, use the closest one and note it in the PR body rather than inventing one.
5. **Check both themes from the code.** For each color you use, confirm the token is defined for light and dark. Check text and borders against their backgrounds in each theme: text 4.5:1, large text 3:1, UI parts like borders and focus rings 3:1. Don't round a failing ratio up.
6. **Check narrow widths by reading the CSS.** You have no browser, so read the layout at 320px, 768px, 1024px and 1440px:
   - Fixed `width`, `min-width` or grid tracks wider than 320px.
   - `white-space: nowrap` or long words with no `overflow-wrap` on user text.
   - Flex rows with no `flex-wrap` or `min-width: 0` on the shrinking child.
   - Absolute positioning that overlaps when the container shrinks.
   - Media queries using the project's breakpoints, mobile first.
7. **Make it accessible as you build.** Native elements first (`<button>` for actions, `<a href>` for navigation, `<label>` for inputs). Visible focus. Icon-only buttons get an accessible name. Headings in order. Landmarks: `<header>` holds the site name and nav only; the hero and everything people came for sit in `<main>`, so a skip link lands on them. A list styled with `list-style: none` gets `role="list"`: Safari with VoiceOver drops its list semantics otherwise. Menus, dialogs, tabs, listboxes and comboboxes follow the WAI-ARIA Authoring Practices pattern for keys and roles. Load `accessibility-engineering` for the detail.
8. **Test.** Add or update tests the way the project already tests UI (component tests, e2e steps). Cover the states from step 3. Run the project's own commands, one per line, for example:
   ```
   npm test
   npm run typecheck
   ```
   Don't install a test runner or type checker just to check your work.

## Don't look AI-generated

The short list. `frontend-design` has the full one.

| AI default | Do this instead |
|---|---|
| Purple or indigo everything | The project's actual palette |
| Gradients for decoration | Flat color, or gradients only where the design system uses them |
| Maximum rounding everywhere | The project's radius scale, which has a hierarchy |
| Generic hero sections and stock card grids | A layout built from what the content and user need, in priority order |
| Lorem ipsum or "Item 1" copy | Realistic content that shows real length and wrapping |
| Big equal padding everywhere | The spacing scale, used to show hierarchy |
| Heavy layered shadows | Subtle or none, unless the design system says otherwise |

If the task names reference screens, take structure and hierarchy from them, never branding, text or imagery.

## Red flags

- A new dependency for state, styling or components the project didn't have.
- Raw hex colors, arbitrary pixel values, inline styles.
- A view with no loading, empty or error state.
- A color that exists only in the light theme.
- Color as the only signal (red/green with no text or icon).
- A `div` with a click handler.
- "Accessibility can wait" or "I'll make it responsive later": retrofitting costs more than building it in.
- "It's just a prototype": prototypes ship. Build the base right.

## Done when

In `open_pull_request`:

- `criteria`: each acceptance line by number, `met`, and evidence (a test name, or file and line).
- `tested.commands`: the exact commands you ran. If one isn't allowed, say so in `tested.skipReason`.
- `body`: what changed and why; the states you built; which themes and widths you checked by reading CSS, and that nothing was checked in a browser or with a screen reader; any token you needed but didn't have; and a "noticed but not touching" list for problems outside the task.
