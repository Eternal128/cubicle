// The hosted demo, as Vercel serves it: static files only. The whole team
// runs inside the page; this proves there's no server behind it.
import { expect, test } from "@playwright/test";

test.use({ baseURL: "http://localhost:4791" });

test("the hosted demo runs the whole team in the browser", async ({ page }) => {
  const apiCalls: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname.startsWith("/api/")) apiCalls.push(req.url());
  });

  await page.goto("/?speed=fast");
  await expect(page.getByRole("complementary", { name: "About this demo" })).toContainText("runs right here in your browser");
  await expect(page.locator(".pixel-person")).toHaveCount(3);
  await expect(page.getByText("Live", { exact: true })).toBeVisible();

  await page.locator(".suggestion").first().click();
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".pixel-person.pose-walking, .pixel-person.status-working").first()).toBeVisible({ timeout: 15_000 });

  const needsYou = page.getByRole("region", { name: /Needs you/ });
  await expect(needsYou).toContainText("business days", { timeout: 30_000 });
  await needsYou.getByPlaceholder("Your answer…").fill("Business days only");
  await needsYou.getByRole("button", { name: "Answer" }).click();
  await expect(needsYou).toBeHidden();

  expect(apiCalls).toEqual([]);
});

test("the hosted demo plans what you actually ask for, with speech bubbles and a mute button", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.locator("#chat-input").fill("i want to make a website to have ecommerce");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks, one PR each, for an online store" })).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("b"); // the task board, by keyboard
  await expect(page.locator(".card-title").filter({ hasText: "Build the product listing page" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".dialog").first()).toBeVisible();

  const mute = page.getByRole("button", { name: "Mute sound" });
  await mute.click();
  await expect(page.getByRole("button", { name: "Turn sound on" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Turn sound on" })).toBeVisible();
});
