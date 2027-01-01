// What you typed, where you were reading and what went wrong all survive:
// switching agents and tabs, requests that fail, and code that doesn't load.
import { expect, type Page, test } from "@playwright/test";
import type { ServerEvent, Task, TeamState } from "../../src/shared/types.js";
import { HOSTED_URL, PORT } from "./ports.js";

/** The real server, for requests that can fail: the hosted demo makes none. */
const SERVER = `http://localhost:${PORT}`;

const task = (id: string, title: string): Task => ({
  id,
  title,
  description: "",
  status: "review",
  assigneeId: null,
  branch: "feat/footer",
  prUrl: "https://github.com/acme/store/pull/1",
  note: null,
  createdAt: 1,
  updatedAt: 1,
});

/**
 * The server's own state with these parts changed, sent once, and a way to push events after it.
 * So a test can put the office in a state the demo takes too long to reach, or never does.
 */
async function feed(page: Page, parts: Partial<TeamState>) {
  await page.addInitScript((parts) => {
    class Feed {
      static CLOSED = 2;
      readyState = 1;
      onopen?: () => void;
      onmessage?: (message: { data: string }) => void;
      constructor() {
        (window as unknown as { feed: Feed }).feed = this;
        void fetch("/api/state")
          .then((res) => res.json())
          .then((state: object) => {
            this.onopen?.();
            this.onmessage?.({ data: JSON.stringify({ type: "snapshot", state: { ...state, ...parts } }) });
          });
      }
      close() {}
    }
    (window as unknown as { EventSource: unknown }).EventSource = Feed;
  }, parts);
}

const push = (page: Page, event: ServerEvent) =>
  page.evaluate((data) => (window as unknown as { feed: { onmessage(m: { data: string }): void } }).feed.onmessage({ data }), JSON.stringify(event));

test("the blog's section links jump without smooth scrolling when you asked for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const jumps: unknown[] = ((window as unknown as { jumps: unknown[] }).jumps = []);
    const real = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      jumps.push(typeof options === "object" ? options.behavior : options);
      real.call(this, options);
    };
  });
  await page.goto(`${HOSTED_URL}/#/blog`);
  await page.locator(".post-row").first().click();
  await page.getByRole("navigation", { name: "On this page" }).getByRole("link").last().click();
  expect(await page.evaluate(() => (window as unknown as { jumps: unknown[] }).jumps)).toEqual(["auto"]);
});

test("a pinch over the office zooms the office, not the whole page", async ({ page }) => {
  await page.goto(`${HOSTED_URL}/?speed=fast`);
  await expect(page.locator(".pixel-person")).toHaveCount(8);
  const pageZooms = await page.locator("svg.office").evaluate((svg) => {
    const { left, top } = svg.getBoundingClientRect();
    return svg.dispatchEvent(new WheelEvent("wheel", { ctrlKey: true, deltaY: -60, bubbles: true, cancelable: true, clientX: left + 200, clientY: top + 200 }));
  });
  expect(pageZooms).toBe(false);
  await expect(page.locator("svg.office.zoomed")).toBeVisible();
});

test("a team that won't stop says so", async ({ page }) => {
  await page.route("**/api/team/*", (route) => route.fulfill({ status: 500, json: { error: "Couldn't stop the team." } }));
  await page.goto(SERVER);
  await page.getByRole("button", { name: /^(Start|Stop) team$/ }).click();
  const alert = page.getByRole("alert").filter({ hasText: "Couldn't stop the team." });
  await expect(alert).toBeVisible();
  await alert.getByRole("button", { name: "Dismiss" }).click();
  await expect(alert).toHaveCount(0);
});

test("checking pull requests says when GitHub asked Cubicle to wait", async ({ page }) => {
  await feed(page, { tasks: [task("t1", "Add a footer")] });
  await page.route("**/api/tasks/sync", (route) => route.fulfill({ status: 429, json: { error: "GitHub asked Cubicle to slow down. It checks again at 10:15." } }));
  await page.goto(SERVER);
  await page.getByRole("tab", { name: /Board/ }).click();
  await page.getByRole("button", { name: "Check PRs" }).click();
  await expect(page.getByText("GitHub asked Cubicle to slow down. It checks again at 10:15.")).toBeVisible();
});

test("a full chat still follows new messages and counts unread ones, but not while you read back", async ({ page }) => {
  const message = (n: number) => ({ id: `msg_${n}`, from: "lead", to: "human", text: `Update ${n}`, at: n });
  await feed(page, { messages: Array.from({ length: 300 }, (_, n) => message(n)) }); // 300: the most the office keeps
  await page.goto(SERVER);
  const list = page.locator(".messages");
  const fromEnd = () => list.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
  await expect(page.getByText("Update 299", { exact: true })).toBeInViewport();
  for (let n = 300; n < 310; n++) await push(page, { type: "message", message: message(n) });
  await expect(page.getByText("Update 309", { exact: true })).toBeInViewport();
  expect(await fromEnd()).toBeLessThanOrEqual(1);

  await list.evaluate((el) => (el.scrollTop = 0));
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(0);
  await push(page, { type: "message", message: message(310) });
  await expect(page.getByText("Update 310", { exact: true })).toBeAttached();
  expect(await fromEnd()).toBeGreaterThan(1000);

  await page.getByRole("tab", { name: /Board/ }).click();
  for (let n = 311; n < 314; n++) await push(page, { type: "message", message: message(n) });
  await expect(page.getByRole("tab", { name: /Chat/ })).toHaveText("Chat3");
});

test("a message you're writing survives looking at the board", async ({ page }) => {
  await page.goto(`${HOSTED_URL}/?speed=fast`);
  await page.getByLabel("To", { exact: true }).selectOption({ label: "Ada" });
  await page.locator("#chat-input").fill("Half a thought");
  await page.getByRole("tab", { name: /Board/ }).click();
  await expect(page.locator("#chat-input")).toHaveCount(0);
  await page.getByRole("tab", { name: /Chat/ }).click();
  await expect(page.locator("#chat-input")).toHaveValue("Half a thought");
  await expect(page.getByLabel("To", { exact: true }).locator("option:checked")).toHaveText("Ada");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator("#chat-input")).toHaveValue("");
});

test("another agent's drawer starts clean, and your message waits with the one it was for", async ({ page }) => {
  await page.goto(`${HOSTED_URL}/?speed=fast`);
  await expect(page.locator(".pixel-person")).toHaveCount(8);
  const ada = page.getByRole("dialog", { name: "Ada" });
  const linus = page.getByRole("dialog", { name: "Linus" });
  await page.getByRole("button", { name: /^Ada, worker/ }).press("Enter");
  await ada.getByLabel(/Command to run in/).fill("git status");
  await ada.getByRole("button", { name: "Run" }).click();
  await expect(ada.locator(".console-out")).toContainText("working tree clean");
  await ada.getByPlaceholder("Message Ada…").fill("Only for Ada");

  await page.getByRole("button", { name: /^Linus, worker/ }).press("Enter");
  await expect(linus.getByPlaceholder("Message Linus…")).toHaveValue("");
  await expect(linus.getByLabel(/Command to run in/)).toHaveValue("");
  await expect(linus.locator(".console-out")).toHaveCount(0);

  await page.getByRole("button", { name: /^Ada, worker/ }).press("Enter");
  await expect(ada.getByPlaceholder("Message Ada…")).toHaveValue("Only for Ada");
});

test("a command still running can be found and stopped after closing the drawer, and outlives a missed answer", async ({ page }) => {
  const run = { id: "run_1", command: "npm run dev", cwd: "/", done: false, exitCode: null };
  const stopped: string[] = [];
  let reads = 0;
  let restarted = false;
  await page.route("**/api/agents/*/console", (route) => route.fulfill({ json: [run] }));
  await page.route("**/api/console/run_1/stop", (route) => {
    stopped.push("run_1");
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/console/run_1?*", (route) => {
    reads++;
    if (restarted) return route.fulfill({ status: 404, json: { error: "Unknown console run run_1" } });
    if (reads === 2) return route.fulfill({ status: 500, json: {} }); // one answer goes missing
    return route.fulfill({ json: { lines: [`line ${reads}`], next: reads, done: false, exitCode: null } });
  });
  await page.goto(SERVER);
  await page.getByRole("button", { name: /^Ada, worker/ }).press("Enter");
  const drawer = page.getByRole("dialog", { name: "Ada" });
  await expect(drawer.locator(".console-out")).toContainText("$ npm run dev");
  await expect(drawer.locator(".console-out")).toContainText("line 3"); // still reading after the miss
  await drawer.getByRole("button", { name: "Stop", exact: true }).click();
  await expect.poll(() => stopped).toEqual(["run_1"]);

  restarted = true;
  await expect(drawer.getByText("Cubicle restarted, so it no longer has this command's output.")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Run", exact: true })).toBeVisible();
});

test("a part that doesn't load says so, and the office stays up", async ({ page }) => {
  await feed(page, { tasks: [task("t1", "Add a footer")] });
  await page.route(/\/assets\/DiffViewer-.*\.js/, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto(SERVER);
  await page.getByRole("tab", { name: /Board/ }).click();
  await page.getByRole("button", { name: "Diff of Add a footer" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "This part of the office didn't load." });
  await expect(alert.getByRole("button", { name: "Reload" })).toBeVisible();
  await alert.getByRole("button", { name: "Close" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.locator("svg.office")).toBeVisible();
});

test("the hosted demo says when its team doesn't load", async ({ page }) => {
  await page.route(/\/assets\/engine-.*\.js/, (route) => route.abort());
  await page.goto(HOSTED_URL);
  await expect(page.getByText("The demo didn't load. Check your connection, then reload the page.")).toBeVisible();
});
