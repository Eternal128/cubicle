// Settings and the other windows over the office: what you type stays, focus
// stays inside, and closing never throws edits away without asking.
import { expect, type Page, test } from "@playwright/test";
import { HOSTED_URL } from "./ports.js";

test.use({ baseURL: HOSTED_URL });

async function openSettings(page: Page) {
  await page.goto("/?speed=fast");
  await expect(page.locator(".pixel-person")).toHaveCount(8);
  await page.getByRole("button", { name: "Settings (,)" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings.getByLabel("Worker 1 name")).toHaveValue("Ada");
  return settings;
}

test("a window keeps focus inside, holds the office's shortcuts, and gives focus back", async ({ page }) => {
  const settings = await openSettings(page);
  await expect(settings.getByRole("button", { name: "Close (Esc)" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  // The browser's own controls may come next, but never the page behind.
  expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement!.closest("dialog"))).toBe(true);
  await settings.getByText("Each worker has a specialty").click(); // focus leaves the controls: keys still stay here
  await page.keyboard.press("b");
  await expect(page.getByRole("tab", { name: /Board/, includeHidden: true })).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await expect(page.getByRole("button", { name: "Settings (,)" })).toBeFocused();

  for (const [button, title] of [
    ["Keyboard shortcuts (?)", "Keyboard shortcuts"],
    ["Catch up: what happened since you last looked (w)", "Since you last caught up"],
  ] as const) {
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByRole("dialog", { name: title })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: button })).toBeFocused();
  }
});
