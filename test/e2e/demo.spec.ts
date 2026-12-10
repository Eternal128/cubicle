// The whole product in a real browser: the built server in demo mode, the
// scripted team, and the UI. From the first message to every task merged.
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "serial" });

test("a demo team goes from one request to merged pull requests", async ({ page }) => {
  await page.goto("/");

  // The office opens with the whole team, off for the day.
  await expect(page.getByText("Demo", { exact: true })).toBeVisible();
  await expect(page.locator(".pixel-person")).toHaveCount(8); // the lead, Ada, Linus, and five checkers in their rooms
  await expect(page.getByRole("button", { name: "Start team" })).toBeVisible();

  // Ask the lead for something, using the suggested request.
  await page.locator(".suggestion").first().click();
  await expect(page.locator(".msg.mine")).toContainText("Polish the store");
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop team" })).toBeVisible();

  // The plan waits for you, like a plan in Claude Code: its tasks, then Start or Keep planning. No Dismiss.
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  await expect(needsYou).toContainText("Here's my plan: 3 tasks");
  await expect(needsYou.getByRole("list", { name: "The plan" }).getByRole("listitem")).toHaveCount(3);
  await expect(needsYou.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  await needsYou.getByRole("button", { name: /^Start/ }).click();
  await expect(page.locator(".msg").filter({ hasText: "Off we go." })).toBeVisible();

  // Linus needs a decision: it shows up as an action item, and the tab title counts it.
  await expect(needsYou).toContainText("business days only, or calendar days");
  await expect(page).toHaveTitle(/^\(1\) /);
  await expect(page.locator(".tag-waiting")).toContainText("Linus");

  // There are choices to click, but typing your own answer still works.
  await expect(needsYou.getByRole("button", { name: /Business days only/ })).toBeVisible();
  await needsYou.getByPlaceholder("Or type an answer…").fill("Business days only");
  await needsYou.getByRole("button", { name: "Answer" }).click();
  await expect(needsYou).toBeHidden();

  // Every task reaches review with a pull request, then Done once "merged"
  // (the first only after its author answers the reviewer's comment).
  // The task board is a tab in the side panel; merged PRs were "ready to merge" first.
  await page.getByRole("tab", { name: /Board/ }).click();

  // While a pull request waits for you, "Why merge?" puts the whole case on one screen.
  const why = page.getByRole("button", { name: /^Why merge\?/ }).first();
  await why.click({ timeout: 30_000 });
  const merge = page.getByRole("dialog", { name: "Why should I merge this?" });
  await expect(merge.getByRole("button", { name: "Close (Esc)" })).toBeFocused();
  await expect(merge.getByRole("list", { name: "Acceptance criteria" }).getByRole("listitem").first()).toContainText("Met.");
  await expect(merge).toContainText("What QA ran");
  await expect(merge).toContainText("What each auditor said");
  await expect(merge).toContainText("Cost");
  await page.keyboard.press("Escape");
  await expect(merge).toBeHidden();
  // Escape closed only the panel: the board is still there.
  await expect(page.getByRole("tab", { name: /Board/ })).toHaveAttribute("aria-selected", "true");

  const done = page.getByLabel(/^Done: \d+$/);
  await expect(done).toHaveAttribute("aria-label", "Done: 3", { timeout: 30_000 });
  await expect(page.locator(".card .branch").first()).toContainText("feat/");

  // Every task carries a checked spec, and the builder's evidence for each criterion.
  const card = page.locator(".col-done .card").filter({ hasText: "Add a dark mode toggle" });
  await expect(card.locator(".spec summary")).toContainText("Low risk");
  await expect(card.locator(".spec summary")).toContainText("3/3 met");
  await card.locator(".spec summary").click();
  await expect(card.locator(".spec-criteria li")).toHaveCount(3);
  await expect(card.locator(".spec-criteria li.met").first()).toContainText("A switch in the header toggles light and dark");
  // The lead picked the skills the builder loads first.
  await expect(card.locator(".spec-skills")).toHaveText("Skills picked: Interface craft, ARIA patterns, Test-driven development");
  await expect(card.locator(".checks-row .c-passed")).toHaveText(["✓ QA", "✓ Accessibility", "✓ Review"]);
  // The accessibility auditor sent it back once: the switch had no name for screen readers.
  await expect(card.locator(".qa-line").filter({ hasText: "Accessibility:" })).toContainText("✓ approved · after 1 round of changes");
  await expect(card.locator(".qa-line").filter({ hasText: "QA:" })).toContainText("✓ passed");
  await expect(card.locator(".qa-line").filter({ hasText: "Review:" })).toContainText("✓ approved · 1 suggestion");
  // QA caught the weekend bug in the shipping estimate before it reached you.
  const shipping = page.locator(".col-done .card").filter({ hasText: "shipping estimate" });
  await shipping.locator(".spec summary").click();
  await expect(shipping.locator(".qa-line").filter({ hasText: "QA:" })).toContainText("Cubicle ran");
  await expect(page.locator(".tag-skill").filter({ hasText: "QA" })).toBeVisible();
  await expect(page.locator(".tag-skill").filter({ hasText: "Review" })).toBeVisible();
  // The reviewer asked for one change to the cart tests before approving them.
  const cart = page.locator(".col-done .card").filter({ hasText: "cart total" });
  await cart.locator(".spec summary").click();
  await expect(cart.locator(".qa-line").filter({ hasText: "Review:" })).toContainText("✓ approved · after 1 round of changes");
  await expect(page.locator(".spend")).not.toHaveText("$0.00");
  // Esc goes back from the board to the chat, where each pull request was announced.
  await page.keyboard.press("Escape");
  await expect(page.getByLabel(/^Done: \d+$/)).toBeHidden();
  await expect(page.locator(".msg").filter({ hasText: "Opened PR" }).first()).toBeVisible();

  // The side panel hides to a button in the top bar and comes back, and nothing floats over the office meanwhile.
  await page.getByRole("button", { name: "Hide the side panel (c)" }).click();
  await expect(page.locator(".chat")).toBeHidden();
  await page.getByRole("button", { name: "Show the side panel (c)" }).click();
  await expect(page.locator(".chat")).toBeVisible();

  // Workers wear their specialty on their name tag.
  await expect(page.locator(".tag-skill").filter({ hasText: "Frontend" })).toBeVisible();

  // Click a desk to see what that agent did.
  await page.getByRole("button", { name: /^Ada, worker/ }).click();
  const drawer = page.getByRole("dialog", { name: "Ada" });
  await expect(drawer).toBeVisible();
  // Ada is the frontend specialist: her own skills come first, behind a closed disclosure.
  const skills = drawer.locator(".drawer-skills summary");
  await expect(skills).toHaveText(/^Skills \(\d+\)$/);
  await expect(drawer.locator(".skill-list li").first()).toBeHidden();
  await skills.click();
  await expect(drawer.locator(".skill-list li").first()).toContainText("Frontend UI engineering");
  await expect(drawer.locator(".stat-context dd")).toHaveText(/^\d+% left: .+ tokens left$/);
  await expect(drawer.locator(".log-entry").filter({ hasText: "Opening a pull request" }).first()).toBeVisible();
  // A reviewer commented on her first PR; she fixed it and replied before it merged.
  await expect(drawer.locator(".log-entry").filter({ hasText: "Replying to the review" }).first()).toBeVisible();
  // Pause and resume one agent, and message her directly.
  await drawer.getByRole("button", { name: "Pause" }).click();
  await expect(drawer.getByText("Paused", { exact: true })).toBeVisible();
  await drawer.getByRole("button", { name: "Resume" }).click();
  await drawer.getByPlaceholder("Message Ada…").fill("Nice work on dark mode!");
  await drawer.getByRole("button", { name: "Send" }).click();
  await expect(drawer.locator(".delivery")).toHaveText(/Seen by Ada/, { timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  // The activity feed has the whole team's timeline; ? lists the shortcuts.
  await page.locator("body").press("a");
  await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
  await expect(page.locator(".feed-item").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("body").press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Zoom in and back to fit.
  await page.getByRole("button", { name: "Zoom in (+)" }).click();
  await expect(page.locator("svg.office.zoomed")).toBeVisible();
  await page.getByRole("button", { name: "Fit the office (0)" }).click();
  await expect(page.locator("svg.office.zoomed")).toHaveCount(0);

  // Drag the office with the cursor at any zoom; a drag that ends on someone doesn't open their desk.
  const office = page.locator("svg.office");
  const box = (await office.boundingBox())!;
  const lounge = page.locator("svg.office .plate text").filter({ hasText: "Lounge" });
  const before = (await lounge.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 60, { steps: 8 });
  await expect(office).toHaveClass(/dragging/);
  await page.mouse.up();
  const after = (await lounge.boundingBox())!;
  expect(after.x - before.x).toBeGreaterThan(80);
  expect(after.y - before.y).toBeGreaterThan(30);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Fit the office (0)" }).click();
  await expect(page.locator("svg.office.zoomed")).toHaveCount(0);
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
