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

test("naming an MCP server never replaces another one", async ({ page }) => {
  const settings = await openSettings(page);
  await settings.getByRole("tab", { name: "Tools and keys" }).click();
  await settings.getByRole("button", { name: "Add a command" }).click();
  const names = settings.getByLabel("Server name");
  await names.first().fill("git");
  await settings.getByLabel("git command", { exact: true }).fill("git-mcp --stdio");

  await settings.getByRole("button", { name: "Add a command" }).click();
  await names.nth(1).fill("");
  await names.nth(1).pressSequentially("git");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.getByText('Two MCP servers are called "git". Give each one its own name.')).toBeVisible();
  await names.nth(1).press("End");
  await names.nth(1).pressSequentially("hub");
  await expect(names).toHaveCount(2);
  await expect(settings.getByLabel("git command", { exact: true })).toHaveValue("git-mcp --stdio");
});

test("command rules can be typed, with spaces and new lines", async ({ page }) => {
  const settings = await openSettings(page);
  await settings.getByRole("tab", { name: "Running" }).click();
  const rules = settings.getByLabel("Extra commands workers may run");
  await rules.fill("");
  await rules.pressSequentially("Bash(make test:*)\nBash(pnpm test:*)");
  await expect(rules).toHaveValue("Bash(make test:*)\nBash(pnpm test:*)");
});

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
