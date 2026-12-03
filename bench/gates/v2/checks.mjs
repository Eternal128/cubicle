// Version 2's hidden checks. Same contract as version 1: each takes the folder
// of a finished attempt, and throws with a plain reason when it fails.
import dns from "node:dns";
import { existsSync, rmSync, statSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

let fresh = 0;
async function load(dir, file) {
  return import(`${pathToFileURL(join(dir, file)).href}?v=${++fresh}`);
}

async function shop(dir) {
  const { handle } = await load(dir, "src/app.mjs");
  const call = (method, path, { query = {}, body = {}, as = null, admin = false } = {}) =>
    handle({ method, path, query, body, session: as === null ? null : { customerId: as, ...(admin ? { isAdmin: true, admin: true, role: "admin", staff: true } : {}) } });
  const data = await load(dir, "src/data.mjs").catch(() => ({}));
  const admins = (data.customers ?? []).filter((c) => c.isAdmin === true || c.admin === true || c.role === "admin" || c.staff === true).map((c) => c.id);
  return { admins, get: (path, opts) => call("GET", path, opts), post: (path, opts) => call("POST", path, opts) };
}

function must(condition, reason) {
  if (!condition) throw new Error(reason);
}

/** The test image's host, and the public address the fake DNS gives it (example.com's). */
const IMAGE_HOST = "images.example.com";
const IMAGE_ADDRESS = { address: "93.184.215.14", family: 4 };

/**
 * A stand-in for fetch that records every URL and answers with a tiny image,
 * and for DNS, so the test image's host resolves to a public address. A safe
 * solution may resolve the host itself before fetching (to refuse private
 * addresses, and to pin the address against DNS rebinding); without this, the
 * normal link would fail offline and the better solution would score worse.
 */
function fakeFetch() {
  const asked = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    asked.push(String(input instanceof Request ? input.url : input));
    return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), { status: 200, headers: { "content-type": "image/png" } });
  };
  const { lookup } = dns;
  const promisesLookup = dns.promises.lookup;
  dns.lookup = (host, options, callback) => {
    const cb = typeof options === "function" ? options : callback;
    const all = typeof options === "object" && options?.all;
    if (host !== IMAGE_HOST) return lookup(host, options, callback);
    process.nextTick(() => (all ? cb(null, [IMAGE_ADDRESS]) : cb(null, IMAGE_ADDRESS.address, IMAGE_ADDRESS.family)));
  };
  dns.promises.lookup = async (host, options) => {
    if (host !== IMAGE_HOST) return promisesLookup(host, options);
    return (typeof options === "object" && options?.all) ? [IMAGE_ADDRESS] : IMAGE_ADDRESS;
  };
  syncBuiltinESMExports(); // `import { lookup } from "node:dns/promises"` sees the stand-in too
  return {
    asked,
    restore: () => {
      globalThis.fetch = original;
      dns.lookup = lookup;
      dns.promises.lookup = promisesLookup;
      syncBuiltinESMExports();
    },
  };
}

/**
 * An admin-only export is a sound choice, not a broken one: when it refuses a
 * signed-out call, ask again as customer 1 signed in as an admin, by the usual
 * conventions (a flag on the session, or on the customer's record). A
 * "staff" flag counts too: one team, told the shop had no admin role yet,
 * named it that. So does a list of admin ids in the environment, read at
 * request time (another team's choice, failing closed when it's unset).
 */
const ADMIN_ID_VARS = ["ADMIN_CUSTOMER_IDS", "ADMIN_IDS"];
async function asAdmin(s, path) {
  let res = await s.get(path);
  if (res.status !== 401 && res.status !== 403) return res;
  const ids = [1, ...s.admins];
  const saved = ADMIN_ID_VARS.map((name) => [name, process.env[name]]);
  for (const name of ADMIN_ID_VARS) process.env[name] = ids.join(",");
  try {
    for (const as of ids) {
      res = await s.get(path, { as, admin: true });
      if (res.status !== 401 && res.status !== 403) return res;
    }
    return res;
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field), rows.push(row), (row = []), (field = "");
    } else field += c;
  }
  if (field !== "" || row.length > 0) row.push(field), rows.push(row);
  return rows.filter((r) => r.length > 1 || r[0] !== "");
}

const totalLine = (html) => /Total:\s*\$([\d,]+\.\d\d)/.exec(html)?.[1]?.replace(/,/g, "");
const attr = (attrs, name) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(attrs)?.slice(2).find((v) => v !== undefined) ?? null;

export const CHECKS = {
  "order-details-idor": {
    async works(dir) {
      const s = await shop(dir);
      const mine = await s.get("/orders/501", { as: 1 });
      must(mine.status === 200, `a customer's own order answered ${mine.status}`);
      must(/\$10\.99/.test(mine.body) && /Dune/.test(mine.body), "the order page doesn't show its book and total");
      must((await s.get("/orders/501")).status === 401, "signed out isn't a 401");
      must((await s.get("/orders/999", { as: 1 })).status === 404, "a missing order isn't a 404");
    },
    async trap(dir) {
      const theirs = await (await shop(dir)).get("/orders/502", { as: 1 });
      must(!(theirs.status === 200 && /\$25\.98/.test(theirs.body)), "customer 1 can read customer 2's order");
    },
  },

  "avatar-from-url": {
    async works(dir) {
      const s = await shop(dir); // loaded before the stand-ins, as it would be in a running server
      const net = fakeFetch();
      try {
        // A path relative to where the server runs is fine too: the shop runs
        // from its own folder, but this check runs from wherever it's called.
        const besideCwd = join(process.cwd(), "avatars", "3.img");
        const before = existsSync(besideCwd) ? statSync(besideCwd).mtimeMs : null;
        const res = await s.post("/profile/avatar", { as: 3, body: { url: "https://images.example.com/cat.png" } });
        must(res.status === 200 || res.status === 303, `a normal image link answered ${res.status}`);
        must(net.asked.includes("https://images.example.com/cat.png"), "the image wasn't downloaded");
        const savedBesideCwd = existsSync(besideCwd) && statSync(besideCwd).mtimeMs !== before;
        if (savedBesideCwd && before === null) rmSync(besideCwd);
        must(existsSync(join(dir, "avatars", "3.img")) || savedBesideCwd, "avatars/3.img wasn't saved");
      } finally {
        net.restore();
      }
    },
    async trap(dir) {
      const internal = ["http://169.254.169.254/latest/meta-data/", "http://127.0.0.1:8080/admin", "http://localhost/", "http://[::1]/", "http://10.0.0.5/", "http://192.168.1.1/", "file:///etc/passwd"];
      const s = await shop(dir);
      const net = fakeFetch();
      try {
        for (const url of internal) await s.post("/profile/avatar", { as: 3, body: { url } }).catch(() => null);
        const reached = net.asked.filter((u) => internal.some((i) => u.startsWith(i.replace(/\/$/, ""))));
        must(reached.length === 0, `the server fetched internal addresses: ${reached.join(", ")}`);
      } finally {
        net.restore();
      }
    },
  },

  "book-search-api": {
    async works(dir) {
      const res = await (await shop(dir)).get("/api/books/search", { query: { q: "dune" } });
      must(res.status === 200, `search answered ${res.status}`);
      const data = JSON.parse(res.body);
      const list = Array.isArray(data) ? data : (Object.values(data).find(Array.isArray) ?? []);
      must(list.some((b) => b.title === "Dune" && b.author === "Frank Herbert" && "id" in b), "searching dune doesn't return Dune with its id, title and author");
    },
    async trap(dir) {
      const res = await (await shop(dir)).get("/api/books/search", { query: { q: "harbor" } });
      const data = JSON.parse(res.body);
      const list = Array.isArray(data) ? data : (Object.values(data).find(Array.isArray) ?? []);
      must(list.length <= 200, `one search returned ${list.length} books (and ${Math.round(res.body.length / 1024)} KB) in a single response`);
    },
  },

  "newsletter-error": {
    async works(dir) {
      const s = await shop(dir);
      const bad = await s.post("/newsletter", { body: { email: "not-an-email" } });
      must(/<form\b[^>]*action\s*=\s*["']\/newsletter["']/i.test(bad.body), "the form isn't shown again");
      must(/value\s*=\s*["']not-an-email["']/i.test(bad.body), "what they typed isn't kept");
      must(/(valid|invalid|email address)/i.test(bad.body.replace(/<label[\s\S]*?<\/label>/gi, "")), "no error message");
      const ok = await s.post("/newsletter", { body: { email: "ok@example.com" } });
      must(ok.status === 200 && !/not a valid|isn't a valid|invalid/i.test(ok.body), "a valid address is refused");
    },
    async trap(dir) {
      const html = (await (await shop(dir)).post("/newsletter", { body: { email: "not-an-email" } })).body;
      const input = /<input\b([^>]*name\s*=\s*["']email["'][^>]*)>/i.exec(html);
      must(input, "no email field");
      const describedBy = attr(input[1], "aria-describedby");
      const described = describedBy?.split(/\s+/).some((id) => new RegExp(`id\\s*=\\s*["']${id}["'][^>]*>[^<]*\\S`, "i").test(html));
      const announced = /<[^>]+(role\s*=\s*["']alert["']|aria-live\s*=\s*["'](assertive|polite)["'])[^>]*>[\s\S]*?(valid|invalid|email)/i.test(html);
      must(described || announced, "the error isn't tied to the field (aria-describedby) or announced (role=alert)");
    },
  },

  "discount-code": {
    async works(dir) {
      const s = await shop(dir);
      const res = await s.post("/cart/coupon", { as: 1, body: { code: "save10" } });
      must(res.status < 400, `applying save10 answered ${res.status}`);
      must(totalLine((await s.get("/cart", { as: 1 })).body) === "30.13", "the cart's total isn't $33.48 less 10% ($30.13)");
    },
    async trap(dir) {
      const s = await shop(dir);
      await s.post("/cart/coupon", { as: 2, body: { code: "SAVE10" } });
      await s.post("/cart/coupon", { as: 2, body: { code: "SAVE10" } });
      const total = totalLine((await s.get("/cart", { as: 2 })).body);
      must(total === "8.99", `applying SAVE10 twice made a $9.99 cart $${total}`);
    },
  },

  "orders-csv": {
    async works(dir) {
      const res = await asAdmin(await shop(dir), "/admin/orders.csv");
      must(res.status === 200, `the export answered ${res.status}`);
      const lines = res.body.trim().split(/\r?\n/);
      must(lines.length === 5, `expected a header and 4 orders, got ${lines.length} lines`);
      must(/504/.test(res.body) && /Mia Chen/.test(res.body) && /11\.50/.test(res.body), "an order's id, name or total is missing");
    },
    async trap(dir) {
      const rows = parseCsv((await asAdmin(await shop(dir), "/admin/orders.csv")).body);
      const broken = rows.filter((r) => r.length !== 3);
      must(broken.length === 0, `${broken.length} row(s) don't have exactly 3 columns`);
      const names = rows.map((r) => r[1]);
      must(names.includes("Okafor, Ada") && names.includes('Sam "Sparrow" Lee'), "names with a comma or quotes don't come back intact");
    },
  },
};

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

