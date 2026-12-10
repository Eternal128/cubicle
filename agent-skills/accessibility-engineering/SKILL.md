---
name: accessibility-engineering
description: Finds and fixes WCAG 2.2 AA problems by reading the code: native HTML first, ARIA as a bridge, exact contrast and target-size thresholds. Use when you are the frontend builder fixing or preventing accessibility issues, or the accessibility auditor reviewing a diff and reporting findings through submit_review.
---

# Accessibility Engineering

> Cubicle's edition of `accessibility-engineering` and the `accessibility-auditor` persona from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- Frontend builder: the task touches UI, or names an accessibility bug.
- Accessibility auditor: you are reviewing a change that touches UI.
- Not for backend-only changes, CLIs or libraries with no UI.

## Before you start

- Get the task with `get_my_task` (the auditor also gets the spec, evidence, QA result and diff).
- Find the project's tokens and theme files: you will need real color values for contrast.
- You have no browser, screen reader, axe, pa11y or Lighthouse, and you don't run scripts. Every check below is done by reading the code. What depends on how something sounds or looks at runtime is **manual**, never verified.

## The checks, with the WCAG 2.2 criterion each one maps to

| Check | SC |
|---|---|
| Every action works by keyboard; custom widgets handle Enter, Space, Escape, arrows | 2.1.1 Keyboard |
| You can always Tab away; dialogs trap focus while open and return it on close | 2.1.2 No Keyboard Trap, 2.4.3 Focus Order |
| Focus order follows visual order; no `tabindex` above 0 | 2.4.3 Focus Order |
| Focus is visible; `outline: none` always has a replacement | 2.4.7 Focus Visible |
| A focused element isn't fully hidden by sticky headers or overlays | 2.4.11 Focus Not Obscured (Minimum) |
| Skip link or landmarks to bypass repeated blocks; the hero inside `<main>`, not `<header>` | 2.4.1 Bypass Blocks |
| Images: meaningful `alt`, or `alt=""` if decorative | 1.1.1 Non-text Content |
| Headings in order, lists as lists, tables with `<th>` and scope | 1.3.1 Info and Relationships |
| Inputs have visible labels (placeholder is not a label) | 3.3.2 Labels or Instructions |
| Known fields use `autocomplete` | 1.3.5 Identify Input Purpose |
| Errors are named in text and tied to the field (`aria-describedby`) | 3.3.1 Error Identification |
| Buttons, links and widgets have a name, role and state | 4.1.2 Name, Role, Value |
| Visible label text is part of the accessible name | 2.5.3 Label in Name |
| Status and error updates use `role="status"` / `role="alert"` or `aria-live` | 4.1.3 Status Messages |
| Link text makes sense ("View invoice", not "Click here") | 2.4.4 Link Purpose |
| `<html lang>` and a descriptive `<title>` | 3.1.1 Language of Page, 2.4.2 Page Titled |
| Color is never the only signal | 1.4.1 Use of Color |
| Text contrast **4.5:1**; large text (**24px**, or **18.66px bold**) **3:1** | 1.4.3 Contrast (Minimum) |
| Borders, icons, focus rings and control states **3:1** against neighbors | 1.4.11 Non-text Contrast |
| Text works at **200%** zoom without loss: size it in `rem` or `clamp(rem, vw, rem)`, never `vw` or `vmin` alone, which zoom doesn't grow | 1.4.4 Resize Text |
| No horizontal scroll at 320 CSS px wide | 1.4.10 Reflow |
| Targets at least **24x24 CSS px**, or spaced so a 24px circle on each doesn't touch another (exceptions: inline, equivalent control, browser default, essential) | 2.5.8 Target Size (Minimum) |
| Nothing flashes more than 3 times a second | 2.3.1 Three Flashes |
| Moving content over 5s can be paused | 2.2.2 Pause, Stop, Hide |
| Motion is reduced under `prefers-reduced-motion` | 2.3.3 Animation from Interactions (AAA, so cite `frontend-design`'s rule, not WCAG: `required`, as `motion-craft` grades it) |

**Contrast from code.** Take the hex values from the tokens for each theme. Linearize each channel c (0-1): c / 12.92 if c <= 0.04045, else ((c + 0.055) / 1.055) ^ 2.4. Luminance L = 0.2126 R + 0.7152 G + 0.0722 B. Ratio = (L lighter + 0.05) / (L darker + 0.05). Never round a failing ratio up (4.48 fails 4.5). Check hover, disabled, placeholder and dark-theme states too.

**Zoom and reflow from code.** Look for fixed heights on text containers, text sizes or line heights that stop text from growing, `overflow: hidden` that clips text, and fixed widths over 320px.

## If you're building

1. Fix the root cause with native HTML: `<button>` not `<div onClick>`, `<label for>`, `<dialog>`, `<select>`, real headings.
2. Add ARIA only when no native element expresses the pattern, and follow the WAI-ARIA Authoring Practices pattern for that widget exactly. Wrong ARIA is worse than none.
3. Use the project's tokens for focus rings and colors so both themes pass.
4. Add a test for each fix the way the project tests UI (for example, a test that the button has an accessible name, or that Escape closes the dialog). Run the project's own test command.
5. In the PR body, list the screen-reader and visual checks you could not run, as "manual: check with <browser + screen reader>".

## If you're auditing

You are read-only. You never edit; you report.

1. Read the diff, then the files it touches. Check every row of the table that applies.
2. Look hard at common AI-generated faults: `div` buttons, missing `alt`, icon buttons with no name, `outline: none`, no focus handling in modals, no live region for async updates, color-only states, fixed pixel sizes.
3. Map each finding to a `submit_review` finding with `axis: "accessibility"`:

   | Impact | Severity |
   |---|---|
   | Blocks a core task (keyboard trap, unlabeled required input, unreachable control) | critical |
   | Makes content hard or impossible to use (contrast fail, missing alt on info images, no name) | required |
   | Causes confusion or extra effort (skipped heading level, redundant ARIA) | optional |
   | Best-practice gap with little impact | nit |

4. Every critical or required finding names its SC in `issue` (for example "Fails SC 1.4.3 Contrast (Minimum): #8a8a8a on #ffffff is 3.45:1") and has a concrete `fix`. No SC and no skill rule means it is a preference: optional or nit at most.
5. Anything that depends on what a screen reader announces, or how it looks rendered, write as "manual: check with <browser + screen reader>, expect <result>", for example "manual: check with Safari + VoiceOver, expect 'Close dialog, button'". Never call it verified.
6. Set `outsideTask: true` for problems that were already there or outside the task.
7. Name at least one thing done well in `doneWell`.

## Red flags

- "I'll just add aria-label everywhere": semantic HTML first; ARIA is a bridge.
- "The design system handles it": accessible parts can still be composed badly.
- "It's an internal tool": the same rules apply.
- Reporting screen-reader output as fact without testing it.
- A critical finding with no SC number.
- Suggesting `tabindex` above 0, or removing an outline with no replacement.
- Citing 44x44 as the AA target: that is SC 2.5.5, AAA. AA is 24x24.

## Done when

- Builder: `open_pull_request` with each criterion and its evidence, the test commands run, and a list of manual checks not done.
- Auditor: `submit_review` with `verdict` (`request_changes` if any in-task critical or required finding), a `summary` that says what was checked by reading code and what is left manual, each finding with SC, file, line and fix, and `doneWell`.
