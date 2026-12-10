---
name: e2e-testing
description: Writes and fixes end-to-end tests in a project that already has a browser test runner (Playwright, Cypress or similar): read the page structure before acting, locate by role and label, no fixed waits, web-first assertions, isolated tests with fixtures, the app server started the way the project starts it, user-visible outcomes and keyboard paths. Says what to do when no browser is installed. For QA and the testing builder. Use when a task needs an end-to-end test or an end-to-end test fails, and only when the project already has an end-to-end runner set up.
---

# End-to-End Testing

> Cubicle's edition of `webapp-testing` from anthropics/skills (Apache-2.0), with the end-to-end parts of `e2e-testing-patterns` and `javascript-testing-patterns` from wshobson/agents (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- The project already has an end-to-end runner: a `playwright.config.*`, a `cypress.config.*`, an `e2e` folder, or a script like `test:e2e` in the package file.
- The task names a user flow that needs proof in a real browser, or an existing end-to-end test fails.

No runner set up? Don't add one unless the task asks. Test the logic below the UI instead (see "If there's no browser"). Examples below are Playwright; the ideas carry to other runners.

## Before you start

1. Read the runner's config: the test folder, `baseURL`, the browsers or projects, `timeout`, `trace`, and how the app server starts (`webServer` in Playwright).
2. Find the project's command for these tests in the package file or README, and any build it needs first. Use that command, not one you assume.
3. Read the existing specs and their helpers: page objects, fixtures, login setup. Reuse them; match their style.
4. Keep end-to-end tests to the flows that matter: sign in, the main task of the page, the flow the task names. Edge cases belong in unit tests (`test-engineering` picks the level).

## Steps

### 1. Look before you act

You can't see the page, so read it before you write a locator.
- Read the components or templates that render the page: the headings, the button text, the form labels, the `aria-label`s, the route. Static HTML: read the file itself.
- If the markup depends on data, write the test with your best locator and let the first run tell you. The runner's error shows the locator it waited for and what it found.
- To see the whole page, add a temporary line to a test (Playwright 1.49 or later): `console.log(await page.locator("body").ariaSnapshot())`. It prints the accessibility tree as text: every role, name and level. Delete the line before you commit.
- Wait for something the user would see (a heading, the main list) before you inspect or act. Don't wait for "network idle"; Playwright's own docs discourage it.

### 2. Locate by role and label

In this order:

| Locator | Use for |
|---|---|
| `getByRole("button", { name: "Save" })` | Anything with a role: buttons, links, headings, dialogs, lists, checkboxes |
| `getByLabel("Email")` | Form fields |
| `getByText("No tasks yet")` | Non-interactive text |
| `getByTestId("price-chart")` | Only when the element has no role or name, and the project already uses test ids |

Never CSS classes, `nth-child`, XPath or DOM structure: they break on every restyle. Scope to a region rather than reaching for `.first()`: `page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: "Save" })`. If no role or label can find a control, that's a finding too: the control has no accessible name.

### 3. Never wait a fixed time

No `waitForTimeout`, no sleeps. Wait for what you need:
- a web-first assertion on what should appear;
- `await page.waitForURL("/dashboard")` after a navigation;
- a response, set up before the click that triggers it:

```ts
const saved = page.waitForResponse((r) => r.url().endsWith("/api/tasks"));
await page.getByRole("button", { name: "Save" }).click();
expect((await saved).status()).toBe(201);
```

A test that needs a longer timeout to pass is waiting on the wrong thing. Never raise a timeout to get green; `flaky-tests` covers finding the cause.

### 4. Use web-first assertions

They retry until the condition holds or the timeout ends:

```ts
await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
await expect(page.getByRole("alert")).toHaveText("Invalid email or password");
await expect(page.getByRole("listitem")).toHaveCount(3);
await expect(page.getByRole("button", { name: "Submit" })).toBeEnabled();
```

Not `expect(await locator.isVisible()).toBe(true)` and not `textContent()` then compare: those check once, at whatever moment the line runs.

### 5. Keep every test isolated

- Each test passes alone and in any order. No test relies on another's data or login.
- Create data in a fixture with setup and teardown (`test.extend`), and make it unique per test, for example from the test's id or worker index. Never depend on rows a previous test left.
- Sign in once in a setup step and reuse the saved session, rather than through the form in every test. Use the project's test accounts from its fixtures; never real credentials.
- Fake third-party services at the network edge (`page.route("**/api.stripe.com/**", ...)`). Tests never call real external services. Keep your own app's backend real if the project's tests do.

### 6. Start the app the way the project does

- If the config has a `webServer` block, the runner starts the app, waits for its URL and stops it after. Run the project's end-to-end command and nothing else.
- Some projects have one script that starts the server, runs the tests and stops it. Use that.
- If the tests expect a server you start by hand, you can't do that here: you run one plain command at a time and can't leave a process running in the background. Say so, and test below the UI.
- Testing builder, if the task allows it: add a `webServer` block using the project's existing start or preview command and port. Keep `reuseExistingServer` as the project has it.
- A port in use is a finding to report, not a process to kill.

### 7. Test what the user sees

Assert visible text, headings, the URL, enabled and checked states, the error message shown. Not component state, store contents, CSS classes or internal calls. Catch silent breakage too: collect console errors during the flow and assert there are none.

```ts
const errors: string[] = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
// ...the flow...
expect(errors).toEqual([]);
```

### 8. Test the keyboard path

For each flow, one test does it with the keyboard only:
- `Tab` moves through controls in a sensible order: `await expect(field).toBeFocused()` after each press;
- `Enter` submits, `Space` toggles, `Escape` closes a dialog;
- after a dialog closes, focus is back on the control that opened it.

### 9. Read a failure without a screen

Read the error and its call log first: they name the locator, what it matched and how long it waited. Wrap the parts of a long flow in `test.step("Add item to cart", ...)` so the report names the step that failed. A recorded trace or screenshot needs a viewer you don't have; don't rely on it. Never `--headed`, `--debug`, `--ui` or `page.pause()`: they need a screen and hang the run.

## If there's no browser

The runner fails with a message like "Executable doesn't exist" or "browserType.launch".
- Never run `npx playwright install` or any other browser install yourself.
- Say so plainly: in `report_tests` `notes`, or the PR body.
- Test the logic below the UI with the project's unit or component tests: the handlers, the state changes, the validation, the rendered roles and labels if the project has a DOM test setup.
- Still write the end-to-end test if the task asks for it, and say it was not run here.

## If you're QA

- Spec files are test files; you may add and change them. Never edit the app code they test.
- Cover each acceptance line that is a user flow, plus its keyboard path. Error states the user sees (a failed save, an empty list) go here only if a unit test can't reach them.
- `report_tests`: the end-to-end command and counts in `notes`, each failure with the step, the locator and expected versus actual: "`Save` click: expected alert 'Saved', got no alert after 5 s".

## If you're building

- Testing builder: reuse and extend the page objects and fixtures. Don't create a second helper for something one already does.
- In `open_pull_request`, list the end-to-end command in `tested.commands` only if it ran here, and name in `body` anything not run (no browser, no server).

## Red flags

- `waitForTimeout`, a sleep, or a raised timeout.
- A locator built from CSS classes, `nth-child` or `.first()` without a reason.
- `expect(await ...)` instead of a web-first assertion.
- Tests that share data or must run in order.
- An assertion on internals instead of what's on screen.
- A real call to a third-party service.
- Installing browsers, or claiming an end-to-end pass that never ran.

## Done when

- Each flow the task names has an end-to-end test that locates by role or label, waits only on conditions, and asserts what the user sees, plus a keyboard path.
- Every test sets up its own data and passes alone and in the full run.
- The project's end-to-end command was run after the last edit, or you said plainly why not and covered the logic below the UI.
