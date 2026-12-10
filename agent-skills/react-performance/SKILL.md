---
name: react-performance
description: Checks React code against Vercel's performance rules in order of impact: request waterfalls, bundle size, server rendering, client data fetching, re-renders, rendering and hot JavaScript, with a small before and after where it helps. Next.js-only rules are marked. For the frontend builder in a React project and the performance auditor (read-only). Use when a task adds or changes React components, data fetching or imports, or asks to make a React app faster.
---

# React Performance

> Cubicle's edition of `react-best-practices` from vercel-labs/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief. `performance-optimization` still applies (metric honesty, baseline, keep or revert). This skill adds the React rules.

## When to use

- Only when `react` is a dependency in `package.json`. Rules marked **(Next.js)** apply only when `next` is one too; Server Component and Server Action rules only with an `app/` directory.

## Before you start

1. `get_my_task`, then read `package.json`: the React version (`use()` needs 19; `<Activity>` and `useEffectEvent` need 19.2), the framework, any data library (SWR, TanStack Query), and whether React Compiler is on (`babel-plugin-react-compiler`, or `reactCompiler` in the Next.js config). With the compiler on, skip the manual `memo`, `useMemo`, `useCallback` and hoisting rules: it does them.
2. Work in section order. One waterfall costs more than every re-render rule together.
3. Add no dependency the task doesn't allow. Every rule here works without one.

## 1. Waterfalls (critical)

- Independent awaits run together.
  ```ts
  // before: 3 round trips
  const user = await fetchUser()
  const posts = await fetchPosts()
  const tags = await fetchTags()
  // after: 1
  const [user, posts, tags] = await Promise.all([fetchUser(), fetchPosts(), fetchTags()])
  ```
- Partial dependencies: start every promise first, chain the dependent one, await once.
  ```ts
  const userP = fetchUser()
  const profileP = userP.then((u) => fetchProfile(u.id))
  const [user, config, profile] = await Promise.all([userP, fetchConfig(), profileP])
  ```
- Put each `await` in the branch that uses it, after early returns. Test a cheap synchronous condition before awaiting a flag or remote value.
- API routes and Server Actions: start independent promises at the top, await them late.
- Nested fetches per item chain inside the item, so one slow item blocks only itself: `Promise.all(ids.map((id) => getChat(id).then((c) => getUser(c.authorId))))`.
- Suspense boundaries: don't await data at page level. Await it in the component that needs it, inside `<Suspense fallback={...}>`, so the rest of the page renders first.

## 2. Bundle size (critical)

- No barrel imports from big libraries (icon sets, component kits, lodash, date-fns): each can cost 200-800 ms to import. Import the file: `import Button from '@mui/material/Button'`. Under strict TypeScript, check the deep path ships types. **(Next.js 13.5+)** `optimizePackageImports` in the config keeps the normal import.
- Heavy components not needed on first render (editors, charts, maps) load lazily: `React.lazy` with `Suspense`, or **(Next.js)** `next/dynamic` with `ssr: false`.
- Load a module only when its feature turns on: `import('./frames')` inside the handler or effect.
- Analytics, logging and error tracking load after hydration.
- Preload on intent: `onMouseEnter` and `onFocus` call `void import('./editor')`.
- Keep import paths analyzable: a map of `() => import('./pages/home')` functions, not an import of a variable. **(Next.js)** Literal `fs` paths in server code, so file tracing stays narrow.

## 3. Server (high: Server Components and SSR)

- **(Next.js)** Check auth and permission inside every Server Action. Each one is a public endpoint; middleware and page guards don't cover a direct call.
- Pass only the fields the client uses across the server-to-client boundary: `<Profile name={user.name} />`, not a 50-field `user`. Don't send one array twice (`list` and `list.toSorted()`): sort on the client.
- Fetch in parallel by composition: sibling async components fetch at once; a parent that awaits before rendering its children makes them wait.
- `React.cache()` dedupes a DB or auth call within one request. Use primitive arguments: an inline object is a new key every call. **(Next.js)** `fetch` already dedupes.
- For data reused across requests within seconds, an LRU cache with a size limit and TTL, under `performance-optimization`'s caching rules.
- Load static I/O (fonts, logos, config) once at module level. Never keep request data in a module-level variable: concurrent renders leak one user's data into another's page.
- **(Next.js)** Logging and analytics go in `after()`, so they don't hold the response.

## 4. Client data (medium-high)

- Share a request across components through the project's data cache (SWR, TanStack Query), not a `useEffect` plus `fetch` per instance. No cache in the project: give the fetch one owner and pass the data down.
- One global listener per event, shared, not one per component instance.
- `{ passive: true }` on touch and wheel listeners that don't call `preventDefault`.
- localStorage: a versioned key (`prefs:v2`), only the fields the UI needs, reads and writes inside `try` (it throws in private mode and when full).

## 5. Re-renders (medium)

- Never declare a component inside another: it remounts on every render and loses its state.
- Derive values during render. Don't copy props into state with an effect.
  ```tsx
  // before
  const [fullName, setFullName] = useState('')
  useEffect(() => setFullName(`${first} ${last}`), [first, last])
  // after
  const fullName = `${first} ${last}`
  ```
- Logic caused by a click or submit goes in that event handler, not in a state flag and an effect.
- Subscribe to the derived boolean, not the raw value: an `isMobile` media query, not the window width, which changes on every pixel.
- Functional updates for state from state: `setItems((cur) => [...cur, item])`. No stale closure, stable callback.
- Lazy initial state for expensive values: `useState(() => parse(raw))`.
- Primitive effect dependencies: `[user.id]`, not `[user]`.
- Don't subscribe to state (search params, storage) you only read inside a callback; read it there.
- Values that change often but aren't shown (pointer position, timers) live in a ref.
- `startTransition` for non-urgent updates; `useDeferredValue` for expensive results of typed input.
- Without the compiler: `memo` an expensive subtree; hoist non-primitive default props (`const NONE: Item[] = []`) or `memo` never hits; no `useMemo` around a cheap primitive expression; split a hook that computes independent things.
- `useEffectEvent` (19.2) reads the latest value inside an effect; it never goes in the dependency array. App-wide setup runs once in the entry module, not in `useEffect(() => ..., [])`.

## 6. Rendering (medium)

- Long lists: `content-visibility: auto` with `contain-intrinsic-size: 0 80px` on each item. With 1,000 items the browser lays out only those on screen.
- Render conditionally with a ternary when the value can be `0` or `NaN`: `{count > 0 ? <Badge count={count} /> : null}`. A bare `count && ...` renders "0", so never use it with numbers.
- `<script>` tags get `defer` or `async`. Use `react-dom`'s `preload` and `preconnect` for critical resources.
- Toggle an expensive panel with `<Activity mode="hidden">` (19.2) to keep its state.
- Client-only values (a theme from storage): set them with a small inline script before hydration, not after it with a flicker. `suppressHydrationWarning` only on expected differences like dates.
- `useTransition`'s `isPending` instead of a hand-made loading flag.
- Animate a wrapper `div`, not the `<svg>`. Round SVG coordinates to what the viewBox needs.

## 7. JavaScript in hot paths (low-medium)

- A `Map` or `Set` for repeated lookups, not `find` or `includes` inside a loop.
- One pass instead of chained `filter().map()` on big arrays; `flatMap` maps and filters at once.
- Return early. Compare lengths before deep comparisons.
- Hoist a `RegExp` out of loops. Cache repeated pure results and storage reads at module level.
- Min and max in one loop, not a sort.
- `toSorted()` instead of sorting a prop in place (check the browser targets).
- Change several styles through one class, not property by property.
- Non-urgent work in `requestIdleCallback`.

## If you're building

- Apply sections 1 to 3 to all code you write. Apply 5 to 7 where the code is hot (lists, typing, animation) or a measure shows a problem, using `performance-optimization`'s one change and keep-or-revert.
- Back bundle claims with the project's own build output (for example `npm run build`, if it prints sizes). Never invent a number.
- In the PR body, list the rules you applied and the before and after of anything you measured.

## If you're auditing (read-only)

You read; you never edit or run anything.

1. Name the React version, framework and compiler status in the summary.
2. Walk the diff in section order. Grade:

   | Finding | Severity |
   |---|---|
   | A Server Action without an auth check; request data in module scope | `critical`, axis `security` |
   | A waterfall on a page load or route; a barrel or whole-library import in the main bundle; a heavy component not split | `required` (`critical` when on every page load) |
   | A re-render or rendering issue in a hot path | `optional`; `required` only with evidence |
   | A section 7 change | `nit` |
   | A missing `memo` with the compiler on | not a finding |

3. Write each `issue` as likely impact with its reason ("three sequential awaits on the product page: three round trips where one would do"), cite file and line, and give the after-shape as the `fix`. Axis `performance` unless the table says otherwise.
4. What only a profiler could show: "manual: check with the React DevTools Profiler".

## Red flags

- Two or more awaits in a row with no dependency between them, or an `await` inside a loop.
- A named import from a big library's root in client code.
- A `useEffect` whose only job is to set state from props.
- A component declared inside a component.
- `useMemo` on everything, or `memo` with a fresh `[]` default.
- Whole database rows passed from server to client.
- Next.js advice in a project without Next.js.

## Done when

- **Builder:** `open_pull_request` notes the rules applied and only numbers from commands you ran.
- **Auditor:** `submit_review` with the stack in the summary, findings in section order with file and line, likely impact unless backed by a real number, a fix on every `critical` and `required`, and at least one `doneWell`.
