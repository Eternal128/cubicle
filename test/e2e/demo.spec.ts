// The whole product in a real browser: the built server in demo mode, the
// scripted team, and the UI. From the first message to every task merged.
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "serial" });

test("a demo team goes from one request to merged pull requests", async ({ page }) => {
  await page.goto("/");

  // The office opens with the whole team, off for the day.
  await expect(page.getByText("Demo", { exact: true })).toBeVisible();
  await expect(page.locator(".pixel-person")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Start team" })).toBeVisible();

  // Ask the lead for something, using the suggested request.
  await page.locator(".suggestion").first().click();
  await expect(page.locator(".msg.mine")).toContainText("Polish the store");
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop team" })).toBeVisible();

  // Linus needs a decision: it shows up as an action item and in the top bar.
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  await expect(needsYou).toContainText("business days only, or calendar days");
  await expect(page.getByText("1 question for you")).toBeVisible();
  await expect(page.locator(".tag-waiting")).toContainText("Linus");

  await needsYou.getByPlaceholder("Your answer…").fill("Business days only");
  await needsYou.getByRole("button", { name: "Answer" }).click();
  await expect(needsYou).toBeHidden();

  // Every task reaches review with a pull request, then Done once "merged"
  // (the first only after its author answers the reviewer's comment).
  // The task board pops up over the office.
  await page.getByRole("button", { name: /Task board/ }).click();
  const done = page.getByLabel(/^Done: \d+$/);
  await expect(done).toHaveAttribute("aria-label", "Done: 3", { timeout: 30_000 });
  await expect(page.locator(".card .branch").first()).toContainText("feat/");
  await expect(page.locator(".msg").filter({ hasText: "Opened PR" }).first()).toBeVisible();
  await expect(page.locator(".spend")).not.toHaveText("$0.00");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel(/^Done: \d+$/)).toBeHidden();

  // The chat hides to a button and comes back.
  await page.getByRole("button", { name: "Hide the chat (c)" }).click();
  await expect(page.locator(".chat")).toBeHidden();
  await page.getByRole("button", { name: /Team chat/ }).click();
  await expect(page.locator(".chat")).toBeVisible();

  // Workers wear their specialty on their name tag.
  await expect(page.locator(".tag-skill").filter({ hasText: "Frontend" })).toBeVisible();

  // Click a desk to see what that agent did.
  await page.getByRole("button", { name: /^Ada, worker/ }).click();
  const drawer = page.getByRole("dialog", { name: "Ada" });
  await expect(drawer).toBeVisible();
  await expect(drawer.locator(".log-entry").filter({ hasText: "Opening a pull request" }).first()).toBeVisible();
  // A reviewer commented on her first PR; she fixed it and replied before it merged.
  await expect(drawer.locator(".log-entry").filter({ hasText: "Replying to the review" }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("light by default, dark on demand, remembered after a reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".office")).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");

  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  // Keyboard: "t" switches back, "/" jumps to the chat box.
  await page.locator("body").click();
  await page.keyboard.press("t");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
  await page.keyboard.press("/");
  await expect(page.locator("#chat-input")).toBeFocused();
});
