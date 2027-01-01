// What you typed, where you were reading and what went wrong all survive:
// switching agents and tabs, requests that fail, and code that doesn't load.
import { expect, test } from "@playwright/test";
import { HOSTED_URL } from "./ports.js";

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
