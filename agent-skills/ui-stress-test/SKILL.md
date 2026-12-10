---
name: ui-stress-test
description: Feeds a component realistic worst-case data through the boundary its real data uses (fixtures, props, API stubs): long and unbreakable names and emails, one-letter names, missing fields, zero, one and huge counts, long labels, non-Latin and right-to-left text, emoji, long numbers and currencies, then names each break and its fix. For QA (tests, or findings in report_tests), the frontend builder (make it hold before the PR) and the code reviewer (read-only: spot components that only work with demo data). Use once a component renders data people or an API supply.
---

# UI Stress Test

> Cubicle's edition of `break-ui` and its CATALOG.md from emilkowalski/skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `frontend-ui-engineering` asks for real-length content; this skill says which values, and what to do when they break.

## When to use

- A component renders names, emails, counts, prices, dates, labels, images or lists that users or an API supply.
- QA on a task that adds or changes such a component.
- Reviewing a diff whose fixtures are all short and filled in.

## Rules

1. **Plausible or schema-backed, never random.** `aaaaaaaa` and 5,000-character names prove nothing. Each value is one a real user could produce, or the real limit from the validation schema, database column, API type or form `maxLength`. "No limit found" is itself a finding.
2. **Change the data, not the component.** The worst case enters where the demo data enters: the fixture, the mock, the props, the API stub. Never hand-edit markup or CSS to make a break; that tests your edit.
3. **Mix failures across rows**, as real data does: row 1 the long name, row 2 the long email, row 3 the one-letter name. The first rows matter most; they are what's on screen.
4. Emails and URLs use `example.com`, `example.org` or `.test`.

## 1. Map the surface

List every value the component renders: field, source, type, limit (with file and line, or "no limit found"), optional or not. Include the ones people forget: counts in headers, relative times, badge and status text, labels from data, tooltips, avatars, and the list's length. Note where front and back disagree: a 50-character input saving to a 255-character column means something longer will arrive through an import or the API.

## 2. Pick worst cases

Take the rows that fit your fields.

- **Names:** `Aleksandra Wiśniewska-Kowalczyk` (long, hyphen, diacritics); `Christopher Alexander Montgomery III` (naive initials give "CI"); `Jo`; `J`; `Đặng Thị Ngọc Hân` (stacked diacritics clipped by tight line height); `王秀英` (no spaces); `نور الهدى عبد الرحمن` (right-to-left); `María José de la Cruz y Fernández`; `dana` (lowercase); `🦊 Fox` (`charAt(0)` returns half an emoji); `👩🏽‍💻 Priya` (one glyph, `.length` of 7); `  Sam   Lee ` (extra spaces); no name, only an email.
- **Unbreakable strings:** `bartholomew.fitzgerald@northwind-industries-holdings.example.com`; `a@b.test`; `first.last+billing-notifications@example.com`; a 100-character URL with a query string; a UUID; `Q3 Board Deck FINAL (revised) v12 [approved by legal].pdf`; `IMG_20250914_183022_HDR_portrait_edited_edited.HEIC`.
- **Labels from data:** `Senior Product Design Engineer, Platform Infrastructure`; a status of `Invitation expired 12 days ago`; `Benachrichtigungseinstellungen` (30 letters, no space); a French label about 30% longer than the English; 12 tags on one item; one tag `customer-feedback-from-enterprise-onboarding`; an empty or all-spaces title; `<script>alert(1)</script>`, `&amp;` and `**bold**`, which must show as literal text; a newline in a one-line field; a 2,000-character description.
- **Numbers and money:** `0`; `1` ("1 members"); `1284` (needs `1,284`); `1000000` (or `1M` where precision doesn't matter); `12345678.9` as currency; `-42.5`; `0.1 + 0.2`; `142%` and `-3%` on a meter; `null`, `undefined`, `NaN`; the `de-DE` locale (`1.284`); a live change from `99` to `100`.
- **Collections:** 0 items; 1 item; exactly the page size, and one more; 1,000+ unpaginated; one item ten times bigger than the rest; two items with the same name.
- **Time:** now ("just now", not "0 seconds ago"); 12 days, 11 months, 3 years ago (absolute date after 7 days); a future date; `1970-01-01`; `2025-12-31T23:30:00-08:00` (a different day in UTC); `1,284 hours`.
- **Media:** an avatar URL that 404s; no avatar; a 4000x200 and a 200x4000 image; a dark transparent logo on the dark theme.
- **States:** loading; an API error; some optional fields filled and others not in one list; every status value at once; no permission; the current user in the list.

Build one worst-case fixture shaped exactly like the demo fixture (same type, same file conventions), plus separate empty, one-item and 1,000-row fixtures.

## 3. Read what breaks

Read the component at its real container width, then at 320px and its widest; at 200% text size; in dark mode and `dir="rtl"` if the product supports them; and on touch (actions that appear only on hover). You have no browser: reason from the CSS and say which breaks you inferred.

| What breaks | Cause | Fix |
|---|---|---|
| Avatar or icon squished into an oval | Flex child shrinking | `flex-shrink: 0` on fixed-size boxes |
| Text runs past its box | Flex or grid child at `min-width: auto` | `min-width: 0`, or `minmax(0, 1fr)` in grid |
| Email or URL past the edge | No break points | `overflow-wrap: anywhere` |
| Trailing menu pushed out of the row | Middle took all the space | `min-width: 0` on the middle, `flex-shrink: 0` on the action |
| Badge wraps to two lines | Badge can shrink | `white-space: nowrap; flex-shrink: 0`, and decide what yields |
| Avatar adrift beside a three-line name | `align-items: center` | `align-items: flex-start` once text can wrap |
| Word split mid-word in a heading | `word-break: break-all` | `overflow-wrap: anywhere` |
| Wrong initials, or a broken glyph | `split(' ')[0][0]` or `charAt(0)` | Graphemes via `Intl.Segmenter`, first and last word skipping Jr, Sr, II, III, an icon fallback |
| A lone dash where the role was | Placeholder for a missing field | Omit the line, or reserve its height on purpose |
| "1 members", "0 member" | Hard-coded plural | `Intl.PluralRules` or a string per count |
| `1284`, `NaN`, `0.30000000000000004` | Raw number | `Intl.NumberFormat` in the user's locale; guard null |
| Numbers jitter as they update | Proportional digits | `font-variant-numeric: tabular-nums` |
| Translated button label overflows | Fixed `width` | Width from content, with a `min-width` |
| Diacritics clipped top or bottom | Tight `line-height` with `overflow: hidden` | Looser line height, no clipping on text |
| Broken-image icon | No error fallback | Initials on error; `object-fit: cover` |
| Ellipsis with no way to read the rest | Truncation alone | `title` or a tooltip, and the full value in a detail view |
| Punctuation and icons on the wrong side | Direction assumed | `dir="auto"` on user text; logical properties (`margin-inline-start`) |
| `<b>` or `&amp;` shown, or markup run | Wrong escaping layer | Escape once at render; never raw HTML from user data |
| 1,000 rows slow to scroll | Every row rendered | Paginate or virtualize, and say which |

Per field, choose: **wrap** what identifies something (names, titles in a detail view); **truncate at the end** secondary text whose start carries the meaning (role, preview); **truncate in the middle** when items differ at the end (file names, paths, emails on one domain); **clamp** card previews to 2 lines (`-webkit-line-clamp: 2`); **never truncate** numbers, amounts, dates or anything people compare.

Grade each break: **Broken** (unreadable, an action unreachable, wrong data), **Ugly** (readable but visibly wrong), **Fragile** (fine now, one realistic step from breaking: no limit, no fallback).

## If you're QA

- Find how the project renders components in tests. If it can, write one test per break, feeding the worst-case fixture through the same props or stub, and assert on output: "shows `1 member`", "renders `<script>alert(1)</script>` as text", "shows initials `CM` for Montgomery III", "shows initials when the avatar fails to load", "shows the empty state for 0 items", "formats 1284 as `1,284`".
- A DOM test environment has no layout, so overflow, squish and clipping can't be asserted there. Assert them only if the project's end-to-end suite renders in a real browser (the row's menu is visible and inside the row at 320px). Otherwise write them as findings from the CSS.
- If nothing can render the component, every break is a written finding.
- Don't install a test library to do this.
- `report_tests`: `fail` for any Broken break in the task's scope, with each in `failures`: case, worst-case value, what happens, file and line. Ugly and Fragile go in `notes`, and fail only when the spec covers them.

## If you're building

- Map the surface, build the fixtures, and read the component against them before `open_pull_request`. Fix by the table, in the shared component, not on each page.
- Keep the worst-case fixtures in the project's fixture or test folder as the regression test. Never wire a demo-data switch into the shipped UI.
- Re-read the demo case after each fix: a fix for the worst case must not break the normal one.
- In the PR body: the fields and limits you found (and any "no limit found"), the breaks you fixed, the truncate or wrap choice per field, and what held up untouched.

## If you're reviewing (read-only)

You read; you never edit or run anything. Signs a component only works with demo data:
- Fixtures and stories all short and filled in ("Jane Doe", `jane@acme.com`, 12 members).
- A text column in a flex row with no `min-width: 0`, or an avatar or trailing action without `flex-shrink: 0`.
- `${count} members`, `split(' ')[0][0]`, `charAt(0)`, raw number interpolation, hand-built "3 days ago".
- `text-overflow: ellipsis` with no `title`, `word-break: break-all`, fixed `width` on buttons, fixed `height` with `overflow: hidden` on text.
- Optional fields rendered without a guard, `<img>` with no error fallback, a list with no empty state, an unbounded list with no pagination.

Each is a finding with `file`, `line` and the value that breaks it. Broken is `required`; Ugly and Fragile are `optional`. Axis `correctness`; `accessibility` for text clipped at 200% size. User data rendered as raw HTML is `critical` on axis `security`.

## Red flags

- Random strings, or a 5,000-character name, as the worst case.
- Breaks found by editing the component's markup instead of its data.
- Testing only long text, and skipping one, zero, missing fields and "1 members".
- Assuming the CSS holds because it looked fine with the demo fixture.

## Done when

- Every rendered value has a source and a limit or "no limit found", and every catalog row that fits was tried.
- Every break has a grade, a cause and a fix with file and line, and the demo case still holds.
- QA: tests added where the setup can render, the rest as findings in `report_tests`. Builder: fixtures kept and the PR body lists breaks, fixes and choices. Reviewer: findings cite the value that breaks.
