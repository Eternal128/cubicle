// A report on the office UI for every PR: screenshots of its main states,
// an accessibility scan and a rendering probe, all on the hosted demo.
// Files land in test-results/ui-report/; CI uploads them as an artifact.
//
// Screenshots are for people to look at; they don't fail the build (fonts
// render differently per OS). The accessibility scan fails on critical issues;
// the rest of its findings, and the probe's numbers, are reported only.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

test.use({ baseURL: "http://localhost:4791" });

const OUT = join("test-results", "ui-report");
mkdirSync(OUT, { recursive: true });

const summary = (text: string) => {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};

async function open(page: Page, theme: "light" | "dark") {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("cubicle:theme", t);
    } catch {
      // The page falls back to light.
    }
  }, theme);
  await page.goto("/?speed=fast");
  await expect(page.locator(".pixel-person")).toHaveCount(8);
}

/** Send the suggested request and wait for the plan; then, if asked, start it and wait for work. */
async function advance(page: Page, to: "plan" | "running") {
  // On a phone the chat starts closed.
  if (!(await page.locator(".suggestion").first().isVisible())) await page.getByRole("button", { name: /Team chat/ }).click();
  await page.locator(".suggestion").first().click();
  // On a phone the open chat covers the plan's buttons, so hide it as a person would.
  if ((page.viewportSize()?.width ?? 1440) < 760) await page.getByRole("button", { name: "Hide the chat (c)" }).click();
  const needsYou = page.getByRole("region", { name: /Needs you/ });
  await expect(needsYou).toContainText("Here's my plan", { timeout: 30_000 });
  if (to === "plan") return;
  await needsYou.getByRole("button", { name: /^Start/ }).click();
  await expect(page.locator(".pixel-person.status-working").first()).toBeVisible({ timeout: 15_000 });
}

const WIDTHS = [
  { name: "phone", width: 390, height: 844 },
  { name: "laptop", width: 1024, height: 768 },
  { name: "desktop", width: 1440, height: 900 },
] as const;

for (const theme of ["light", "dark"] as const) {
  for (const size of WIDTHS) {
    test(`screenshots: ${theme}, ${size.name}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await open(page, theme);
      const shot = (state: string) => page.screenshot({ path: join(OUT, `${state}-${theme}-${size.name}.png`) });
      await shot("1-idle");
      await advance(page, "plan");
      await shot("2-plan");
      await page.getByRole("region", { name: /Needs you/ }).getByRole("button", { name: /^Start/ }).click();
      await expect(page.locator(".pixel-person.status-working").first()).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(1500); // let people reach their desks
      await shot("3-running");
    });
  }
}

test("accessibility: no critical issues in the office, the plan or the task board", async ({ page }) => {
  await open(page, "light");
  const scans: { state: string; violations: Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"] }[] = [];
  const scan = async (state: string) => scans.push({ state, violations: (await new AxeBuilder({ page }).analyze()).violations });

  await scan("idle");
  await advance(page, "plan");
  await scan("plan");
  await page.keyboard.press("b");
  await expect(page.locator(".board-sheet")).toBeVisible();
  await scan("board");

  writeFileSync(join(OUT, "axe.json"), JSON.stringify(scans, null, 2));
  const rows = scans.flatMap(({ state, violations }) => violations.map((v) => `| ${state} | ${v.impact} | ${v.id} | ${v.nodes.length} |`));
  summary(["### Accessibility (axe)", "", rows.length ? "| State | Impact | Rule | Elements |\n| --- | --- | --- | ---: |" : "No issues found.", ...rows, ""].join("\n"));

  const critical = scans.flatMap(({ state, violations }) => violations.filter((v) => v.impact === "critical").map((v) => `${state}: ${v.id} (${v.help})`));
  expect(critical).toEqual([]);
});

test("rendering probe while the team works", async ({ page }) => {
  await open(page, "light");
  await advance(page, "running");
  const result = await page.evaluate(async () => {
    const svg = document.querySelector("svg.office")!;
    let changes = 0;
    const observer = new MutationObserver((list) => (changes += list.length));
    observer.observe(svg, { subtree: true, attributes: true, childList: true });
    const SECONDS = 5;
    let frames = 0;
    let slow = 0;
    let worst = 0;
    let last = performance.now();
    const end = last + SECONDS * 1000;
    await new Promise<void>((done) => {
      const tick = (t: number) => {
        const gap = t - last;
        last = t;
        frames++;
        if (gap > 20) slow++;
        worst = Math.max(worst, gap);
        if (t < end) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    observer.disconnect();
    return {
      fps: Math.round(frames / SECONDS),
      framesOver20ms: slow,
      worstFrameMs: Math.round(worst),
      domChangesPerSecond: Math.round(changes / SECONDS),
      svgRects: svg.querySelectorAll("rect").length,
    };
  });
  writeFileSync(join(OUT, "probe.json"), JSON.stringify(result, null, 2));
  summary(
    [
      "### Rendering probe (team working, 1440×900)",
      "",
      "| fps | Frames over 20 ms | Worst frame | DOM changes / s | SVG rects |",
      "| ---: | ---: | ---: | ---: | ---: |",
      `| ${result.fps} | ${result.framesOver20ms} | ${result.worstFrameMs} ms | ${result.domChangesPerSecond} | ${result.svgRects} |`,
      "",
    ].join("\n"),
  );
  // Reported, not gated: CI machines vary too much for a frame-rate limit.
  expect(result.fps).toBeGreaterThan(0);
});
