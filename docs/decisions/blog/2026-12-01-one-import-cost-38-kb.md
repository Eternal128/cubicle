# One import cost the office 38 KB

*2026-12-01 · James William Hanzell · No ADR: a performance fix, with a guard so it stays fixed. Work in [Eternal128/cubicle#31](https://github.com/Eternal128/cubicle/pull/31) and the `feat/lighter-ui-bundle` branch.*

The office is the first thing you see in Cubicle, so how fast it appears matters more than almost anything else in the UI. This post is about a bundle that was 40% bigger than it needed to be, the single line that caused most of it, and how I made sure it can't quietly come back.

## The numbers

Sizes for the main chunk, the JavaScript the browser must load before the office can paint:

| | Raw | Gzip |
| --- | ---: | ---: |
| Before | 427.5 KB | 130.9 KB |
| After | 296.0 KB | 93.1 KB |
| Saved | 131.5 KB | 37.8 KB (29%) |

Gzip is what goes over the wire. Raw is closer to what the browser has to parse and compile, which on a slow phone costs more than the download.

## The culprit: one constant

Cubicle's code is split so that `src/shared/` holds what both the server and the browser need ([`AGENTS.md`](../../../AGENTS.md), architecture rules). Two files matter here:

- `shared/types.ts`: plain TypeScript types. They vanish at compile time.
- `shared/schemas.ts`: zod schemas for every REST body, MCP tool input and config file. These are real code that runs.

The server needs the schemas, because every external input is validated with zod. The browser doesn't: the server already validated everything it sends. The browser only needs the **types**, and `import type` is erased by TypeScript, so it costs nothing.

But `panels/SettingsModal.tsx` had this:

```ts
import { SECRET_MASK } from "../../shared/schemas.js";
```

`SECRET_MASK` is the string `"••••••••"`, shown instead of a saved secret. Eight bullet characters. Importing it pulled in zod and every schema in the project. In the built file there were 322 occurrences of `_zod`.

### Why tree-shaking didn't save us

You'd expect Vite's bundler to keep the constant and drop the rest. It doesn't, and the reason is worth understanding.

Tree-shaking can drop an export nobody uses only if evaluating it has no side effects. `schemas.ts` is full of top-level statements like:

```ts
export const websiteDomain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, "...");
```

That's a chain of function calls into a third-party library, running when the module loads. The bundler can't prove those calls have no side effects (they could register something globally, mutate a shared object, log), so it has to keep them. Keeping them means keeping zod. Once you import **any value** from that module, the module's top level runs, and everything it touches ships.

### The fix, and the guard

The fix is three lines: `SECRET_MASK` moves to its own file, `shared/mask.ts`, with no imports. `schemas.ts` re-exports it, so server code didn't change.

The fix isn't the interesting part. Anyone could add another value import from `schemas.ts` next week and undo it, and nothing would fail. The bundle would just get slower. So there's a unit test, `test/unit/web-bundle.test.ts`, that reads every file under `src/web/` and fails if any of them imports a non-type name from `shared/schemas.ts`:

```ts
return [...text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"[./]+\/shared\/schemas\.js"/g)].some(
  ([, wholeType, names]) => !wholeType && names!.split(",").some((n) => n.trim() && !n.trim().startsWith("type ")),
);
```

It accepts both `import type { X }` and `import { type X }`. It skips `src/web/demo/`, because the hosted demo runs the server's core in the browser and really does need zod. That code is in a chunk loaded after the office appears, so it doesn't count against first paint.

A regex over source is crude. A lint rule would be more precise. But this costs nothing to run, has no new dependency, and fails with the file name, which is what matters.

## The rest: don't load what you can't see

On its own, moving the constant took the main chunk from about 124 KB to 96 KB gzipped (measured in [#31](https://github.com/Eternal128/cubicle/pull/31)), so zod was roughly three quarters of the saving. The rest came from asking, for each part of the UI: does it need to exist before the office is on screen?

Most panels don't. Settings, the task board, the agent drawer, the activity feed and the shortcut list all open on demand. They now load with `React.lazy`, from `panels/lazy.tsx`:

```ts
const load = {
  board: () => import("../board/TaskBoard.js"),
  activity: () => import("./ActivityFeed.js"),
  extras: () => import("./Extras.js"),
  settings: () => import("./SettingsModal.js"),
  drawer: () => import("./AgentDrawer.js"),
};
```

Lazy loading has a well-known downside: the first click on a panel now waits for a network request. Two things hide that.

**Preload when idle.** Once the office is on screen, `preloadPanels()` fetches every panel chunk in a `requestIdleCallback` (with a 3 second timeout, and a `setTimeout` fallback for browsers that don't have it). By the time you click anything, the chunk is almost always cached. A failed preload is ignored: opening the panel tries again.

**Skeletons in the right shape.** While a panel loads, a placeholder with the same frame takes its place: the drawer's aside, the modal's box, a few lines for a panel's header and rows. When the real panel arrives, nothing jumps. That matters for layout stability, and for screen readers: the placeholder is `role="status"` with the label "Loading", and the frames are `aria-busy`.

Two smaller fixes rode along:

- The "resumed work" toast re-rendered every 2 seconds for the life of the page, just to notice when it should hide. It now sets one timeout for the time it has left.
- The font tokens named Inter and JetBrains Mono first, but neither was ever downloaded. Visitors who happened to have them installed got a different look from everyone else. The tokens now name only system faces every visitor has.

## Making it stay fixed: a budget in CI

A one-off fix decays. The real goal was that the next person to add 30 KB to first paint finds out in their PR, not from a user.

`scripts/check-bundle.mjs` runs in CI after the build. It works out which files are loaded **before the office appears**:

1. every script and stylesheet `index.html` references (the entry, `modulepreload`s, CSS);
2. then, following each script's static `import "./x.js"` statements, everything those pull in.

Chunks reached only through `import()` (the lazy panels, the demo engine) are listed but don't count. Each file is gzipped in memory to get the size as served.

The budget is **96 KB of JavaScript and 18 KB of CSS, gzipped**. Over it, CI fails with a message that says what to do: load the new code on demand, or raise the budget in the same PR with a reason. Every run also writes a table of every file's size to the GitHub job summary, so you can see where the bytes went without downloading anything.

A note on units: the script's KB is 1,024 bytes. Vite reports kB as 1,000. So the script's numbers read a little lower than Vite's for the same file.

The main chunk sits at 93.1 KB against a 96 KB budget. That's tight on purpose. A budget with lots of headroom doesn't catch anything.

## Checking more than size

The same CI change added `test/e2e/ui-report.spec.ts`, which runs on every PR and uploads its output as a `ui-report` artifact:

- **Screenshots** of three states (idle, the lead's plan, the team at work) in light and dark at phone, laptop and desktop widths.
- **An axe accessibility scan** with `@axe-core/playwright` (a new dev-only dependency). Critical issues fail the build; the rest are reported.
- **A frame-rate and DOM-churn probe** while the team works, because the office animates people walking, and a regression there wouldn't show up in bundle size at all.

## What I'd watch

- **The guard is about `schemas.ts` only.** Another heavy shared module could cause the same problem. If that happens, the test should become a general rule: `src/web/` may import values only from an allow-list of light shared files.
- **The budget will need raising someday.** That's fine, as long as it happens in the PR that needs it, with a reason.
- **Lazy loading moves cost, it doesn't remove it.** The panels still download. They just stop blocking the office.
