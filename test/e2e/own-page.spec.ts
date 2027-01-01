// Which pages may use the office's API, in a real browser: its own, on both of
// its addresses, and no other, not even one on another localhost port.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { PORT } from "./ports.js";

for (const host of ["localhost", "127.0.0.1"]) {
  test(`the office's own page works on ${host}`, async ({ page }) => {
    const live = page.waitForResponse((r) => r.url().endsWith("/api/events"));
    await page.goto(`http://${host}:${PORT}/`);
    expect((await live).status()).toBe(200);
    await expect(page.locator(".pixel-person").first()).toBeVisible();
    expect(await page.evaluate(async () => (await fetch("/api/stack/detect", { method: "POST" })).status)).toBe(200);
  });
}

test("a page on another localhost port can't use the API", async ({ page }) => {
  const other = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end("<h1>Another app</h1>"));
  await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
  try {
    for (const host of ["localhost", "127.0.0.1"]) {
      await page.goto(`http://${host}:${(other.address() as AddressInfo).port}/`);
      const office = `http://${host}:${PORT}`;

      const posted = page.waitForResponse(`${office}/api/messages`);
      await page.evaluate((url) => fetch(`${url}/api/messages`, { method: "POST", mode: "no-cors", body: '{"text":"from another page"}' }), office);
      expect((await posted).status()).toBe(403);

      // A plain GET like an image's: the browser sends no Origin with it.
      const got = page.waitForResponse(`${office}/api/setup`);
      await page.evaluate((url) => fetch(`${url}/api/setup`, { mode: "no-cors" }).catch(() => undefined), office);
      expect((await got).status()).toBe(403);
      expect((await got).request().headers()["origin"]).toBeUndefined();
    }
    const state = await (await page.request.get(`http://localhost:${PORT}/api/state`)).text();
    expect(state).not.toContain("from another page");
  } finally {
    await new Promise((done) => other.close(done));
  }
});
