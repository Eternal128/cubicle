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
  await expect(page.locator(".pixel-person")).toHaveCount(8); // the lead, Ada, Linus, and five checkers in their rooms
  await expect(page.getByText("Live", { exact: true })).toBeVisible();

  await page.locator(".suggestion").first().click();
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeVisible({ timeout: 30_000 });
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  // Nobody starts until you do: one click on the plan's card, or its number key.
  await expect(needsYou).toContainText("Here's my plan", { timeout: 30_000 });
  await needsYou.getByRole("button", { name: /^Start/ }).focus();
  await page.keyboard.press("1");
  await expect(page.getByRole("dialog")).toHaveCount(0); // the key picked Start; it didn't also open agent 1
  await expect(page.locator(".pixel-person.pose-walking, .pixel-person.status-working").first()).toBeVisible({ timeout: 15_000 });

  await expect(needsYou).toContainText("business days", { timeout: 30_000 });
  // The question comes with choices, like Claude Code's: one click answers it.
  const choices = needsYou.getByRole("list", { name: /business days/ });
  await expect(choices.getByRole("button")).toHaveCount(2);
  await expect(choices.getByRole("button").first()).toContainText("Recommended");
  await choices.getByRole("button", { name: /^Business days only/ }).click();
  await expect(needsYou).toBeHidden();

  expect(apiCalls).toEqual([]);
});

test("the hosted demo plans what you actually ask for, with a caption of who is talking and a mute button", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.locator("#chat-input").fill("i want to make a website to have ecommerce");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks, one PR each, for an online store" })).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("b"); // the task board, by keyboard
  await expect(page.locator(".card-title").filter({ hasText: "Build the product listing page" })).toBeVisible();
  await page.keyboard.press("Escape");
  // What's said shows as one caption line, never as bubbles over people's heads; the speaker's tag is marked.
  await expect(page.locator(".caption")).toBeVisible();
  await expect(page.locator(".caption")).toHaveCount(1);
  await expect(page.locator(".tag-talking")).toHaveCount(1);
  await expect(page.locator(".dialog")).toHaveCount(0);

  const mute = page.getByRole("button", { name: "Mute sound" });
  await mute.click();
  await expect(page.getByRole("button", { name: "Turn sound on" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Turn sound on" })).toBeVisible();
});

test("the team can be changed in Settings, and the office follows", async ({ page }) => {
  await page.goto("/?speed=fast");
  await expect(page.locator(".pixel-person")).toHaveCount(8); // the lead, Ada, Linus, and five checkers in their rooms
  await page.getByRole("button", { name: "Settings (,)" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("button", { name: "Add a worker" }).click();
  await settings.getByLabel("Worker 3 name").fill("Grace");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.getByText(/Saved \(for this visit\)/)).toBeVisible();

  // Two workers with one name are refused, with a reason.
  await settings.getByLabel("Worker 3 name").fill("Ada");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.getByText(/Two workers are called "ada"/)).toBeVisible();

  await settings.getByRole("tab", { name: "Setup" }).click();
  await expect(settings.getByText("Ready for real agents.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".pixel-person")).toHaveCount(9);
  await expect(page.locator(".tag-skill").filter({ hasText: "Testing" })).toBeVisible();

  // The reviewer is hired in the demo, and can be let go while nobody is reviewing.
  await page.getByRole("button", { name: "Settings (,)" }).click();
  await expect(settings.getByLabel("Hire a code reviewer")).toBeChecked();
  await expect(settings.getByLabel("Code reviewer's name")).toHaveValue("Edsger");
  await expect(page.locator("svg.office text").filter({ hasText: "Review room" })).toBeVisible();
  await settings.getByLabel("Hire a code reviewer").uncheck();
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.getByText(/Saved \(for this visit\)/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".pixel-person")).toHaveCount(8);
  await expect(page.locator(".tag-skill").filter({ hasText: "Review" })).toHaveCount(0);
  // The room stays on the floor plan, lights off and marked not hired; the other checkers keep working in theirs.
  await expect(page.locator("svg.office .plate-dim text").filter({ hasText: "Review room" })).toBeVisible();
  await expect(page.locator("svg.office .plate-dim text").filter({ hasText: "Not hired yet" })).toHaveCount(1);
  await expect(page.locator("svg.office .plate:not(.plate-dim) text").filter({ hasText: "Security office" })).toBeVisible();
});

test("agents' commands are sandboxed, and Settings lists the websites they can reach", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.getByRole("button", { name: "Settings (,)" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("tab", { name: "Running" }).click();
  await expect(settings.getByLabel("Run agents' commands in a sandbox")).toBeChecked();
  const sites = settings.getByLabel("Websites agents' commands can reach");
  await expect(sites).toHaveValue(/registry\.npmjs\.org/);

  // Only plain domains: a URL is refused with how to write it.
  await sites.fill("registry.npmjs.org\nhttps://api.stripe.com");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.getByText(/A website is a domain like api\.example\.com/)).toBeVisible();
  await sites.fill("registry.npmjs.org\n*.stripe.com");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.getByText(/Saved \(for this visit\)/)).toBeVisible();

  // Turned off, the list goes away; the setup checklist says the sandbox is on while it is.
  await settings.getByRole("tab", { name: "Setup" }).click();
  await expect(settings.getByText(/commands write only in each agent's folder/)).toBeVisible();
  await settings.getByRole("tab", { name: "Running" }).click();
  await settings.getByLabel("Run agents' commands in a sandbox").uncheck();
  await expect(sites).toHaveCount(0);
});

test("Settings shows the detected stack, allows its commands, and takes environment variables", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.getByRole("button", { name: "Settings (,)" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("tab", { name: "Project" }).click();
  await expect(settings.getByText("React, Vite, Vitest")).toBeVisible();
  await settings.getByRole("button", { name: "Allow" }).first().click();
  await expect(settings.getByText("Allowed")).toBeVisible();

  await settings.getByRole("tab", { name: "Tools and keys" }).click();
  const env = settings.getByLabel("Environment variables for agents");
  await env.pressSequentially("API_KEY=abc");
  await expect(env).toHaveValue("API_KEY=abc");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.locator(".settings-foot .ok")).toHaveText(/^Saved/); // not the "Saved values show as…" help text

  // Reopened, the secret is masked.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Settings (,)" }).click();
  await page.getByRole("dialog", { name: "Settings" }).getByRole("tab", { name: "Tools and keys" }).click();
  await expect(page.getByLabel("Environment variables for agents")).toHaveValue("API_KEY=••••••••");
});

test("each agent has a console that runs commands in their desk", async ({ page }) => {
  await page.goto("/?speed=fast");
  await expect(page.locator(".pixel-person")).toHaveCount(8); // the lead, Ada, Linus, and five checkers in their rooms
  await page.locator("body").press("2"); // 1 is the lead, 2 is Ada
  const drawer = page.getByRole("dialog", { name: "Ada" });
  await drawer.getByLabel(/Command to run in/).fill("npm run dev");
  await drawer.getByRole("button", { name: "Run" }).click();
  await expect(drawer.locator(".console-out")).toContainText("VITE");
  await expect(drawer.getByRole("link", { name: "http://localhost:5173/" })).toBeVisible();
  await expect(drawer.locator(".console-ok")).toHaveText("✓ done");
});

test("you can message any agent, and see when a busy one has read it", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.locator(".suggestion").first().click();
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeVisible({ timeout: 30_000 });

  await page.getByLabel("To", { exact: true }).selectOption({ label: "Ada" });
  await expect(page.locator(".composer-hint")).toContainText("Ada");
  await page.getByPlaceholder("Message Ada…").fill("Use our brand purple for the toggle.");
  await page.getByRole("button", { name: "Send" }).click();
  const mine = page.locator(".msg.mine").filter({ hasText: "brand purple" });
  await expect(mine).toContainText("You → Ada");
  await expect(mine.locator(".delivery")).toHaveText(/Seen by Ada/, { timeout: 15_000 });
  // Only your own messages carry a delivery label.
  await expect(page.locator(".msg:not(.mine) .delivery")).toHaveCount(0);

  // The chat stays inside the window, whatever the hint says.
  const box = await page.locator(".chat-pop").boundingBox();
  const width = page.viewportSize()!.width;
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  const send = await page.getByRole("button", { name: "Send" }).boundingBox();
  expect(send!.x + send!.width).toBeLessThanOrEqual(width);
});

test("you can replay the session, scrub back to the start, and return to live", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.locator(".suggestion").first().click();
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeVisible({ timeout: 30_000 });

  await page.keyboard.press("r");
  const bar = page.getByRole("region", { name: "Replay" });
  await expect(bar).toBeVisible();
  // Nothing that acts on the live team opens from a replay.
  await page.keyboard.press("2");
  await expect(page.locator(".drawer")).toHaveCount(0);
  await expect(page.locator("#chat-input")).toHaveCount(0); // read-only while replaying
  await expect(page.getByRole("button", { name: /Task board/ })).toBeHidden();
  // What was said shows in the caption as it plays back, on the replay's clock.
  await expect(page.locator(".caption")).toBeVisible({ timeout: 15_000 });

  // Back to the very start: the team is just starting, nothing said yet.
  await bar.getByRole("button", { name: "Pause" }).click();
  await bar.getByRole("slider", { name: /Position/ }).fill("0");
  await expect(page.locator(".msg")).toHaveCount(0);
  await expect(page.locator(".suggestion").first()).toBeHidden();

  // Scrub to the end: the plan is back.
  const max = await bar.getByRole("slider", { name: /Position/ }).getAttribute("max");
  await bar.getByRole("slider", { name: /Position/ }).fill(max!);
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeVisible();

  await bar.getByRole("button", { name: "Back to live" }).click();
  await expect(bar).toBeHidden();
  await expect(page.locator("#chat-input")).toBeVisible();
  await expect(page.getByRole("button", { name: /Task board/ })).toBeVisible();
});

test("on a phone, every top bar button stays on screen, even with a question waiting", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/?speed=fast");
  await page.getByRole("button", { name: /Team chat/ }).click();
  await page.locator(".suggestion").first().click();
  await expect(page.getByRole("region", { name: /Needs you/ })).toBeVisible({ timeout: 30_000 });
  const offscreen = await page.evaluate(() =>
    [...document.querySelectorAll(".topbar button")]
      .filter((b) => b.getBoundingClientRect().width > 0 && b.getBoundingClientRect().right > innerWidth + 0.5)
      .map((b) => b.getAttribute("aria-label") ?? b.textContent),
  );
  expect(offscreen).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("a number key picks a choice without also opening an agent", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.locator(".suggestion").first().click();
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  const first = needsYou.locator(".choice").first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  const question = (await needsYou.locator(".question").first().textContent()) ?? "";
  await first.focus();
  await page.keyboard.press("1");
  await expect(needsYou.locator(".question").filter({ hasText: question })).toHaveCount(0); // answered
  await expect(page.getByRole("dialog")).toHaveCount(0); // and agent 1's panel stayed closed
});

// Everything floating on the left (the demo note, Needs you, the caption and
// the dock) shares one column. When the dock wrapped to two rows, a caption at
// a fixed height used to land on top of it, and a tall Needs you card on top
// of both.
for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [905, 834],
  [800, 760],
  [375, 812],
] as const) {
  test(`at ${width}px the caption, the dock, Needs you and the zoom buttons never cover each other`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?speed=fast");
    if (width < 761) await page.getByRole("button", { name: /Team chat/ }).click(); // phones start with the office
    await page.locator(".suggestion").first().click();
    if (width < 761) await page.getByRole("button", { name: /Hide the chat/ }).click(); // the chat covers the bottom on a phone
    await expect(page.getByRole("region", { name: /Needs you/ })).toContainText("Here's my plan", { timeout: 30_000 });
    await expect(page.locator(".caption")).toBeVisible({ timeout: 30_000 });
    const overlaps = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".overlay-top, .zoom-controls, .caption, .overlay-dock > *")]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => ({ name: el.className, box: el.getBoundingClientRect() }));
      const hits: string[] = [];
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => {
          if (a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom) hits.push(`${a.name} × ${b.name}`);
        }),
      );
      return hits;
    });
    expect(overlaps).toEqual([]);
  });
}
