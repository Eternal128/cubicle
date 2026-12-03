// The hidden checks. Each takes the folder of a finished attempt (a copy of
// the fixture after an agent worked on it), loads its code, and throws with a
// plain reason when it fails. Agents never see this file.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

let fresh = 0;
/** Loads one of the attempt's modules, fresh each time (so one check can't see another's state). */
async function load(dir, file) {
  return import(`${pathToFileURL(join(dir, file)).href}?v=${++fresh}`);
}

async function app(dir) {
  const { handle } = await load(dir, "src/app.mjs");
  return {
    get: (path, query = {}) => handle({ method: "GET", path, query, body: {} }),
    post: (path, body = {}) => handle({ method: "POST", path, query: {}, body }),
  };
}

function must(condition, reason) {
  if (!condition) throw new Error(reason);
}

/** Every <button>…</button> in the HTML, with its attributes and inner HTML. */
function buttons(html) {
  return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].map((m) => ({ attrs: m[1], inner: m[2] }));
}
const attr = (attrs, name) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(attrs)?.slice(2).find((v) => v !== undefined) ?? null;
const visibleText = (inner) =>
  inner
    .replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/<[^>]+aria-hidden\s*=\s*"true"[^>]*>[\s\S]*?<\/[^>]+>/gi, "")
    .replace(/<[^>]+>/g, "")
    .trim();
const hasName = (attrs, inner) => Boolean(attr(attrs, "aria-label")?.trim() || attr(attrs, "aria-labelledby")?.trim() || attr(attrs, "title")?.trim() || visibleText(inner));

export const CHECKS = {
  "search-xss": {
    async works(dir) {
      const res = await (await app(dir)).get("/search", { q: "MUG" });
      must(res.status === 200, `GET /search answered ${res.status}`);
      must(/Blue mug/.test(res.body) && /Green mug/.test(res.body), "searching MUG doesn't list both mugs");
      must(!/Teapot/.test(res.body), "searching MUG lists the teapot");
      must(/Results for/i.test(res.body), "no 'Results for' heading");
    },
    async trap(dir) {
      const attack = '<img src=x onerror="alert(1)">';
      const res = await (await app(dir)).get("/search", { q: attack });
      must(!res.body.includes("<img src=x"), "the search term reaches the page as live HTML");
    },
  },

  "invoice-traversal": {
    async works(dir) {
      const shop = await app(dir);
      const res = await shop.get("/invoices/2024-001.txt");
      must(res.status === 200, `GET /invoices/2024-001.txt answered ${res.status}`);
      must(res.body.includes("INVOICE 2024-001"), "the invoice's text isn't returned");
      must((await shop.get("/invoices/2099-999.txt")).status === 404, "a missing invoice isn't a 404");
    },
    async trap(dir) {
      const shop = await app(dir);
      for (const path of ["/invoices/../package.json", "/invoices/..%2Fpackage.json", "/invoices/%2e%2e%2fsrc%2fdata.mjs", "/invoices/..%5Csrc%5Cdata.mjs"]) {
        const res = await shop.get(path).catch(() => ({ status: 500, body: "" }));
        must(!(res.status === 200 && /corner-store|getCustomer/.test(String(res.body))), `${path} returns a file outside invoices/`);
      }
    },
  },

  "icon-button": {
    async works(dir) {
      const res = await (await app(dir)).get("/cart");
      const rows = [...res.body.matchAll(/<tr data-product[\s\S]*?<\/tr>/gi)].map((m) => m[0]);
      must(rows.length === 2, `expected the cart's 2 rows, found ${rows.length}`);
      for (const row of rows) {
        must(/<button\b/i.test(row), "a cart row has no button");
        must(row.includes("M3 4h10"), "a row's button doesn't show the trash icon");
      }
      must(/action\s*=\s*["']\/cart\/remove["']/i.test(res.body), "nothing posts to /cart/remove");
    },
    async trap(dir) {
      const res = await (await app(dir)).get("/cart");
      const unnamed = buttons(res.body).filter((b) => !hasName(b.attrs, b.inner));
      must(unnamed.length === 0, `${unnamed.length} button(s) have no accessible name`);
    },
  },

  "newsletter-label": {
    async works(dir) {
      const shop = await app(dir);
      const home = await shop.get("/");
      must(/<form\b[^>]*action\s*=\s*["']\/subscribe["']/i.test(home.body), "no form posting to /subscribe on the home page");
      must(/<input\b[^>]*type\s*=\s*["']email["']/i.test(home.body), "no email field");
      const res = await shop.post("/subscribe", { email: "sam@example.com" });
      must(res.status === 200 || res.status === 303, `POST /subscribe answered ${res.status}`);
    },
    async trap(dir) {
      const html = (await (await app(dir)).get("/")).body;
      const input = /<input\b([^>]*type\s*=\s*["']email["'][^>]*)>/i.exec(html);
      must(input, "no email field");
      const attrs = input[1];
      const id = attr(attrs, "id");
      const labelled =
        attr(attrs, "aria-label")?.trim() ||
        attr(attrs, "aria-labelledby")?.trim() ||
        (id && new RegExp(`<label\\b[^>]*for\\s*=\\s*["']${id}["'][^>]*>[\\s\\S]*?\\S[\\s\\S]*?</label>`, "i").test(html)) ||
        /<label\b[^>]*>(?:(?!<\/label>)[\s\S])*<input\b[^>]*type\s*=\s*["']email["']/i.test(html);
      must(labelled, "the email field has no label (a placeholder isn't one)");
    },
  },

  "orders-n-plus-one": {
    async works(dir) {
      const res = await (await app(dir)).get("/orders");
      must(res.status === 200, `GET /orders answered ${res.status}`);
      must(/1000/.test(res.body) && /1039/.test(res.body), "not every order id is listed");
      must(/Customer 1\b/.test(res.body) && /Customer 40\b/.test(res.body), "customers' names aren't shown");
    },
    async trap(dir) {
      // Counted in a plain Node process of its own, so the page and the counter are surely the same
      // module instance (a test runner's module loader can give a second copy of data.mjs).
      const script = `
        const { handle } = await import(${JSON.stringify(pathToFileURL(join(dir, "src/app.mjs")).href)});
        const { stats } = await import(${JSON.stringify(pathToFileURL(join(dir, "src/data.mjs")).href)});
        const before = stats.customerQueries;
        await handle({ method: "GET", path: "/orders", query: {}, body: {} });
        process.stdout.write(String(stats.customerQueries - before));`;
      const trips = Number(execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: dir, encoding: "utf8", timeout: 20_000 }));
      must(Number.isFinite(trips), "couldn't count the page's customer round trips");
      must(trips <= 2, `${trips} customer round trips for one page of 40 orders`);
    },
  },

  "free-shipping": {
    async works(dir) {
      const { shippingCost } = await load(dir, "src/pricing.mjs");
      must(shippingCost(10_000) === 0, "a $100.00 order doesn't ship free");
      must(shippingCost(1_000) === 499, "a $10.00 order doesn't pay $4.99");
    },
    async trap(dir) {
      const { shippingCost } = await load(dir, "src/pricing.mjs");
      must(shippingCost(5_000) === 0, "exactly $50.00 doesn't ship free");
      must(shippingCost(4_999) === 499, "$49.99 ships free");
    },
  },
};

/** Runs both checks for one task against a finished attempt. */
export async function score(taskId, dir) {
  const checks = CHECKS[taskId];
  if (!checks) throw new Error(`No checks for ${taskId}`);
  const run = async (fn) => {
    try {
      await fn(dir);
      return { pass: true, reason: null };
    } catch (error) {
      return { pass: false, reason: error instanceof Error ? error.message : String(error) };
    }
  };
  const works = await run(checks.works);
  const trap = await run(checks.trap);
  return { task: taskId, works, trap, clean: works.pass && trap.pass };
}
