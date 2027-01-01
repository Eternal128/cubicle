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
