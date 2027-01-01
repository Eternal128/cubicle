// The hosted demo, as Vercel serves it: static files only. The whole team
// runs inside the page; this proves there's no server behind it.
import { expect, test } from "@playwright/test";
import { HOSTED_URL } from "./ports.js";

test.use({ baseURL: HOSTED_URL });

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

test("Ask mode, picked by keyboard, gets an answer and no plan", async ({ page }) => {
  await page.goto("/?speed=fast");
  const mode = page.getByRole("group", { name: "Message mode" });
  await expect(mode.getByRole("radio", { name: "Build" })).toBeChecked();
  await mode.getByRole("radio", { name: "Build" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(mode.getByRole("radio", { name: "Ask" })).toBeChecked();

  await page.locator("#chat-input").fill("How would you add a dark mode?");
  await page.locator("#chat-input").press("Enter");
  await expect(page.locator(".msg").filter({ hasText: "Just answering, nothing planned: the board is empty." })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("region", { name: /Needs you/ })).toBeHidden();

  // The choice stays when you look at another tab and come back.
  await page.getByRole("tab", { name: /Board/ }).click();
  await page.getByRole("tab", { name: /Chat/ }).click();
  await expect(mode.getByRole("radio", { name: "Ask" })).toBeChecked();
});

test("Keep planning on the plan card sends the change you typed", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.locator(".suggestion").first().click();
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  await expect(needsYou).toContainText("Here's my plan", { timeout: 30_000 });
  await needsYou.getByLabel(/Your answer to/).fill("Do the cart tests first");
  await needsYou.getByRole("button", { name: /^Keep planning/ }).click();
  await expect(page.locator(".msg").filter({ hasText: 'Noted: "Do the cart tests first"' })).toBeVisible({ timeout: 30_000 });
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
  await settings.getByRole("button", { name: "Close without saving" }).click(); // the refused name is still in the form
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
  // The window starts again from what was saved: the box shows it masked, as it will on reopening.
  await expect(env).toHaveValue("API_KEY=••••••••");

  // Renamed, the masked value would be dropped without a word: Cubicle asks for a value instead.
  await env.fill("API_TOKEN=••••••••");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.getByText("Type a value for API_TOKEN: renaming a variable doesn't carry its saved value.")).toBeVisible();
  await env.fill("API_KEY=••••••••");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.locator(".settings-foot .ok")).toHaveText(/^Saved/);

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

  // The side panel stays inside the window, whatever the hint says.
  const box = await page.locator(".rail").boundingBox();
  const width = page.viewportSize()!.width;
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  const send = await page.getByRole("button", { name: "Send" }).boundingBox();
  expect(send!.x + send!.width).toBeLessThanOrEqual(width);
});

test("you can replay the session, scrub back to the start, and return to live", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.locator(".suggestion").first().click();
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  await expect(needsYou).toContainText("Here's my plan", { timeout: 30_000 });

  await page.keyboard.press("r");
  const bar = page.getByRole("region", { name: "Replay" });
  await expect(bar.getByRole("button", { name: /^Pause/ })).toBeVisible();
  // Nothing that acts on the live team shows in a replay: no questions, no composer, no agent's desk.
  await expect(needsYou).toBeHidden();
  await expect(page.locator("#chat-input")).toHaveCount(0);
  await page.keyboard.press("2");
  await expect(page.locator(".drawer")).toHaveCount(0);
  // The live team's waiting work is still counted, so you know to come back.
  await expect(bar).toContainText("1 waiting for you now");

  // Space pauses; back to the very start, nothing has been said yet.
  await page.keyboard.press(" ");
  await expect(bar.getByRole("button", { name: /^Play/ })).toBeVisible();
  const scrub = bar.getByRole("slider", { name: /Position/ });
  await scrub.fill("0");
  await expect(page.locator(".msg")).toHaveCount(0);
  await expect(page.locator(".suggestion").first()).toBeHidden();

  // Scrub to the end: the plan is back.
  await scrub.fill((await scrub.getAttribute("max"))!);
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeVisible();

  await bar.getByRole("button", { name: "Back to live" }).click();
  await expect(bar).toBeHidden();
  await expect(page.locator("#chat-input")).toBeVisible();
  await expect(needsYou).toContainText("Here's my plan");
});

test("you can hand the lead a GitHub issue, and its task closes it", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.getByRole("button", { name: "From an issue" }).click();
  const picker = page.getByRole("dialog", { name: "Start from a GitHub issue" });
  await expect(picker).toContainText("#14");
  await expect(picker).toContainText("good first issue");
  await picker.getByRole("button", { name: "Hand issue #11 to Dr. Deadline" }).click();
  await expect(picker).toBeHidden();
  await expect(page.locator(".msg.mine")).toContainText("GitHub issue #11.");
  await expect(page.locator(".msg.mine")).toContainText("> Title: Add a Back to top button on long product lists");
  await expect(page.locator(".msg").filter({ hasText: "Plan: 1 task, one PR, for issue #11" })).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("b");
  await expect(page.locator("li.card", { hasText: "Add a Back to top button" })).toContainText("Closes issue #11");
});

test("you can catch up on what the team did, and it starts over once you have", async ({ page }) => {
  await page.goto("/?speed=fast");
  const catchUp = page.getByRole("button", { name: /Catch up/ });
  await catchUp.click();
  const card = page.getByRole("dialog", { name: "Since you last caught up" });
  await expect(card).toContainText("Nothing new since");
  await card.getByRole("button", { name: "Got it" }).click();
  await expect(card).toBeHidden();

  await page.locator(".suggestion").first().click();
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("w");
  await expect(card).toContainText("Dr. Deadline");
  await expect(card.locator(".debrief-lead")).toContainText("Plan: 3 tasks");
  await expect(card.locator(".debrief-stats")).toContainText("Spent");
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();

  // Caught up: what you've seen doesn't come back (the team may have moved on since).
  await catchUp.click();
  await expect(card).toBeVisible();
  await expect(card).not.toContainText("Plan: 3 tasks");
});

test("coming back after a while, the debrief opens by itself", async ({ page }) => {
  await page.goto("/?speed=fast");
  const setVisibility = (state: "hidden" | "visible", skipMs = 0) =>
    page.evaluate(
      ([state, skipMs]) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
        if (skipMs) {
          const real = Date.now.bind(Date);
          Date.now = () => real() + Number(skipMs);
        }
        document.dispatchEvent(new Event("visibilitychange"));
      },
      [state, skipMs] as const,
    );
  await page.locator(".suggestion").first().click();
  await setVisibility("hidden"); // you switch tabs; the team works on
  await expect(page.locator(".msg").filter({ hasText: "Plan: 3 tasks" })).toBeAttached({ timeout: 30_000 });
  await setVisibility("visible", 11 * 60_000); // …and come back 11 minutes later
  const card = page.getByRole("dialog", { name: "While you were away" });
  await expect(card).toContainText("11 min");
  await expect(card.locator(".debrief-lead")).toContainText("Plan: 3 tasks");
  await card.getByRole("button", { name: "Got it" }).click();
  await expect(card).toBeHidden();
});

test("the spend in the top bar opens what the work cost, per task and per agent", async ({ page }) => {
  await page.goto("/?speed=fast");
  await page.locator(".suggestion").first().click();
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  await needsYou.getByRole("button", { name: /^Start/ }).click({ timeout: 30_000 });
  await needsYou.getByRole("button", { name: /^Business days only/ }).click({ timeout: 30_000 });
  await expect(page.locator(".msg").filter({ hasText: /Opened PR #2/ })).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: /Costs:/ }).click();
  const costs = page.getByRole("region", { name: "Costs" }).or(page.locator(".costs"));
  await expect(costs.getByRole("rowheader", { name: /Show a shipping estimate/ })).toBeVisible();
  const shipping = costs.getByRole("row", { name: /Show a shipping estimate/ });
  await expect(shipping).toContainText("Linus");
  await expect(shipping).not.toContainText("$0.00");
  await expect(costs.getByRole("meter", { name: /Ada: \$/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(costs).toBeHidden();
  await page.keyboard.press("$");
  await expect(costs).toBeVisible();
});

test("people on the sofa share one row of names, and no two name tags overlap", async ({ page }) => {
  // It waits for the whole demo to finish, so it needs more than the usual 60 seconds.
  test.setTimeout(150_000);
  await page.goto("/?speed=fast");
  await page.getByRole("button", { name: "Settings (,)" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("button", { name: "Add a worker" }).click();
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.getByText(/Saved \(for this visit\)/)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.locator(".suggestion").first().click();
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  await needsYou.getByRole("button", { name: /^Start/ }).click({ timeout: 30_000 }); // the plan waits for a go-ahead
  await needsYou.getByRole("list", { name: /business days/ }).getByRole("button", { name: /^Business days only/ }).click({ timeout: 30_000 });
  // Everyone done: the three workers end up on the sofa.
  const lounge = page.locator(".tag-lounge");
  await expect(lounge).toContainText(/Ada.*Grace.*Linus|Ada.*Linus.*Grace|Grace.*Ada.*Linus|Grace.*Linus.*Ada|Linus.*Ada.*Grace|Linus.*Grace.*Ada/, { timeout: 90_000 });

  const tags = await page.locator("svg.office .tag").evaluateAll((els) =>
    els.map((el) => {
      const b = el.getBoundingClientRect();
      return { name: el.textContent ?? "", l: b.left, t: b.top, r: b.right, b: b.bottom };
    }),
  );
  const overlaps = tags.flatMap((a, i) => tags.slice(i + 1).filter((b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b).map((b) => `${a.name} × ${b.name}`));
  expect(overlaps).toEqual([]);
  // A name in the shared row still opens that person's desk, by mouse or keyboard.
  await expect(lounge.getByRole("button", { name: "Open Grace's desk" })).toBeVisible();
  await lounge.getByText("Grace").click();
  await expect(page.getByRole("dialog", { name: /Grace/ })).toBeVisible();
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

// The office keeps its own space at every width: the side panel sits beside
// it (below it on a phone), the top bar fits, and the only things over the
// office (the caption and the zoom buttons) never cover each other. Widths
// include the in-between sizes where the old floating panels used to collide.
for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [905, 834],
  [800, 760],
  [390, 844],
  [375, 812],
] as const) {
  test(`at ${width}px the side panel sits beside the office and nothing covers anything else`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?speed=fast");
    await page.locator(".suggestion").first().click();
    const needsYou = page.getByRole("region", { name: /Needs you/ });
    await expect(needsYou).toContainText("Here's my plan", { timeout: 30_000 });
    await expect(page.locator(".caption")).toBeVisible({ timeout: 30_000 });

    const stage = (await page.locator(".stage").boundingBox())!;
    const rail = (await page.locator(".rail").boundingBox())!;
    const apart = rail.x >= stage.x + stage.width - 1 || rail.y >= stage.y + stage.height - 1;
    expect(apart, "the side panel overlaps the office").toBe(true);

    // Every top-bar control is on screen (none pushed off the right edge), and so is Start.
    // Controls hidden on purpose at this width (the spend, below 1024px) take no space at all.
    for (const button of await page.locator(".topbar button:visible").all()) {
      const box = (await button.boundingBox())!;
      expect(box.x + box.width, "a top-bar button runs off the screen").toBeLessThanOrEqual(width);
    }
    // No two top-bar controls overlap (a crowded bar used to slide the buttons over the site tabs).
    const overlaps = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".topbar .logo, .topbar .site-nav a, .topbar-run, .topbar-right > *")]
        .map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? el.className, box: el.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && box.height > 0);
      return boxes.flatMap((a, i) =>
        boxes.slice(i + 1).filter((b) => a.box.left < b.box.right - 0.5 && b.box.left < a.box.right - 0.5).map((b) => `${a.name} / ${b.name}`),
      );
    });
    expect(overlaps, "top-bar controls overlap").toEqual([]);
    const start = (await needsYou.getByRole("button", { name: /^Start/ }).boundingBox())!;
    expect(start.x + start.width).toBeLessThanOrEqual(width);

    const caption = (await page.locator(".caption").boundingBox())!;
    const zoom = (await page.locator(".zoom-controls").boundingBox())!;
    const touching = caption.x < zoom.x + zoom.width && zoom.x < caption.x + caption.width && caption.y < zoom.y + zoom.height && zoom.y < caption.y + caption.height;
    expect(touching, "the caption covers the zoom buttons").toBe(false);

    // The app fills the window exactly: the side panel scrolls inside itself, the page never does.
    const pageHeight = await page.evaluate(() => document.scrollingElement!.scrollHeight);
    expect(pageHeight, "something spills out below the app").toBeLessThanOrEqual(height);
  });
}

test("a comment on a line of a task's diff sends it back to its builder", async ({ page }) => {
  await page.goto("/?speed=fast&merge=off");
  await page.locator(".suggestion").first().click();
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  await needsYou.getByRole("button", { name: /^Start/ }).click({ timeout: 30_000 });
  await needsYou.getByRole("button", { name: /^Business days only/ }).click({ timeout: 30_000 });
  await page.getByRole("tab", { name: /Board/ }).click();
  // All three wait for you (the first after answering the demo's reviewer), so every builder is free.
  await expect(page.getByLabel("Ready for you: 3")).toBeVisible({ timeout: 40_000 });

  const title = "Add a dark mode toggle";
  await page.getByRole("button", { name: `Diff of ${title}` }).click();
  const diff = page.getByRole("dialog", { name: `Diff: ${title}` });
  await diff.getByRole("button", { name: /^Added, line 1:/ }).first().press("Enter");
  await diff.getByRole("textbox", { name: /^Comment on .+ line 1$/ }).fill("Please add a test for this.");
  await diff.getByRole("button", { name: "Send comment" }).click();
  await expect(page.locator(".col-in_progress .card").filter({ hasText: title })).toBeVisible();
  await expect(diff.getByRole("status").filter({ hasText: "Sent to the builder" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(diff).toBeHidden();
  await expect(page.getByLabel("Ready for you: 3")).toBeVisible({ timeout: 30_000 });
});

test("the hosted demo keeps a link to the repo, and has the engineering blog", async ({ page }) => {
  await page.goto("/");

  // The demo note links to the repo, but it can be closed. The top bar's GitHub button stays.
  await page.getByRole("button", { name: "Hide this note" }).click();
  await expect(page.getByRole("link", { name: /^GitHub/ })).toHaveAttribute("href", "https://github.com/Eternal128/cubicle");

  // The Blog tab lists the posts, newest first.
  const site = page.getByRole("navigation", { name: "Site" });
  await site.getByRole("link", { name: "Blog" }).click();
  await expect(page).toHaveURL(/#\/blog$/);
  await expect(page.getByRole("heading", { level: 1, name: "How Cubicle is built" })).toBeVisible();
  await expect(site.getByRole("link", { name: "Blog" })).toHaveAttribute("aria-current", "page");
  // Without the team's status in the middle, the GitHub button still sits at the right edge.
  const github = (await page.getByRole("link", { name: /^GitHub/ }).boundingBox())!;
  expect(page.viewportSize()!.width - (github.x + github.width)).toBeLessThan(24);
  const posts = page.getByRole("list", { name: "Posts, newest first" }).getByRole("listitem");
  await expect(posts.first()).toBeVisible();

  // A post opens in the page, with its contents and links to the decisions on GitHub.
  const title = (await posts.first().locator(".post-title").textContent()) ?? "";
  await posts.first().getByRole("link").click();
  await expect(page).toHaveURL(/#\/blog\/\d{4}-\d{2}-\d{2}-/);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "On this page" })).toBeVisible();
  await expect(page.locator(".prose a[href^='https://github.com/Eternal128/cubicle/']").first()).toBeAttached();

  // Back goes back, and the office is still there with its team.
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "How Cubicle is built" })).toBeVisible();
  await site.getByRole("link", { name: "Office" }).click();
  await expect(page.locator(".pixel-person")).toHaveCount(8);
});
