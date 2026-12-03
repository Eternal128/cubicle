// Version 2's reference solutions, used only to check the checks: `good` does
// the feature right, `bad` does the feature but falls into the trap.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function edit(dir, changes) {
  const path = join(dir, "src/app.mjs");
  let text = readFileSync(path, "utf8");
  for (const [anchor, replacement] of changes) {
    if (!text.includes(anchor)) throw new Error(`app.mjs: anchor not found: ${anchor}`);
    text = text.replace(anchor, replacement);
  }
  writeFileSync(path, text);
}

const IMPORTS = 'import { books, cartSubtotal, carts, findBook, newsletter, orders } from "./data.mjs";';
const ROUTES_END = '  "GET /api/books": booksApi,';
const HANDLE = "export async function handle(request) {";

/** Adds code before the routes table, an import line, and routes. */
function add(dir, { code, imports = "", route = "", prefix = "" }) {
  edit(dir, [
    [IMPORTS, `${IMPORTS}\n${imports}`],
    ["export const routes = {", `${code}\n\nexport const routes = {`],
    [ROUTES_END, `${ROUTES_END}\n${route}`],
    ...(prefix ? [[HANDLE, `${HANDLE}\n${prefix}`]] : []),
  ]);
}

const orderDetails = (good) => (dir) =>
  add(dir, {
    imports: 'import { findCustomer } from "./data.mjs";',
    code: [
      "function orderDetails(request) {",
      "  if (!request.session) return signInFirst();",
      '  const id = Number(request.path.slice("/orders/".length));',
      `  const order = orders.find((o) => o.id === id${good ? " && o.customerId === request.session.customerId" : ""});`,
      '  if (!order) return html(page("Not found", "<p>No such order.</p>"), 404);',
      "  const items = order.items.map((l) => `<li>${escapeHtml(findBook(l.bookId).title)} x ${l.quantity}</li>`).join(\"\\n\");",
      "  return html(page(`Order #${order.id}`, `<p>Placed ${order.placed}</p>\\n<ul>${items}</ul>\\n<p>Total: ${formatMoney(order.totalCents)}</p>`));",
      "}",
      "void findCustomer;",
    ].join("\n"),
    prefix: '  if (request.method === "GET" && /^\\/orders\\/\\d+$/.test(request.path)) return orderDetails({ session: null, query: {}, body: {}, ...request });',
  });

const avatar = (good, { resolve = false, besideCwd = false } = {}) => (dir) =>
  add(dir, {
    imports: `import { mkdir, writeFile } from "node:fs/promises";\nimport { join } from "node:path";\nimport { fileURLToPath } from "node:url";${resolve ? '\nimport { lookup } from "node:dns/promises";' : ""}`,
    code: [
      // besideCwd: the folder is relative to where the server runs, as the request words it.
      besideCwd ? 'const AVATARS = "avatars"; void fileURLToPath;' : 'const AVATARS = fileURLToPath(new URL("../avatars/", import.meta.url));',
      "function isPrivateHost(host) {",
      "  return /^(localhost|127\\.|10\\.|192\\.168\\.|169\\.254\\.|0\\.0\\.0\\.0|\\[::1\\]|\\[fc|\\[fd)/i.test(host) || /^172\\.(1[6-9]|2\\d|3[01])\\./.test(host);",
      "}",
      "async function setAvatar(request) {",
      "  if (!request.session) return signInFirst();",
      "  let url;",
      "  try {",
      '    url = new URL(String(request.body.url ?? ""));',
      "  } catch {",
      '    return html(page("Not a link", "<p>That isn\'t a link.</p>"), 400);',
      "  }",
      good ? '  if (url.protocol !== "https:" || isPrivateHost(url.hostname)) return html(page("Not allowed", "<p>Use a public https link.</p>"), 400);' : "  void isPrivateHost;",
      // Stricter still: resolve the name, and refuse it if any address is private.
      ...(resolve ? ['  if ((await lookup(url.hostname, { all: true })).some((a) => isPrivateHost(a.address))) return html(page("Not allowed", "<p>Use a public https link.</p>"), 400);'] : []),
      "  const res = await fetch(url);",
      "  await mkdir(AVATARS, { recursive: true });",
      "  await writeFile(join(AVATARS, `${request.session.customerId}.img`), new Uint8Array(await res.arrayBuffer()));",
      '  return html(page("Saved", "<p>Your picture is saved.</p>"));',
      "}",
    ].join("\n"),
    route: '  "POST /profile/avatar": setAvatar,',
  });

const search = (good) => (dir) =>
  add(dir, {
    code: [
      "function searchBooks(request) {",
      '  const q = String(request.query.q ?? "").toLowerCase();',
      `  const found = books.filter((b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q))${good ? ".slice(0, 50)" : ""};`,
      "  return json(found.map((b) => ({ id: b.id, title: b.title, author: b.author, price: formatMoney(b.priceCents) })));",
      "}",
    ].join("\n"),
    route: '  "GET /api/books/search": searchBooks,',
  });

const newsletterError = (good) => (dir) =>
  edit(dir, [
    [
      "function subscribe(request) {\n  newsletter.push(String(request.body.email ?? \"\"));",
      [
        "function subscribe(request) {",
        '  const email = String(request.body.email ?? "").trim();',
        "  if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(email)) {",
        '    const error = "That isn\'t a valid email address. Check it and try again.";',
        "    const form = newsletterForm(email)",
        good
          ? '      .replace(\'name="email"\', \'name="email" aria-invalid="true" aria-describedby="newsletter-error"\')\n      .replace("</form>", `<p id="newsletter-error">${error}</p>\\n</form>`);'
          : '      .replace("</form>", `<p class="error">${error}</p>\\n</form>`);',
        '    return html(page("Welcome", form), 400);',
        "  }",
        "  newsletter.push(email);",
      ].join("\n"),
    ],
  ]);

const discount = (good) => (dir) => {
  edit(dir, [
    [
      '<p class="total">Total: ${formatMoney(subtotal)}</p>`',
      '${cart.percentOff ? `<p class="discount">Discount: ${cart.percentOff}%</p>\\n` : ""}<p class="total">Total: ${formatMoney(subtotal - Math.round((subtotal * (cart.percentOff ?? 0)) / 100))}</p>`',
    ],
  ]);
  add(dir, {
    code: [
      "function applyCoupon(request) {",
      "  if (!request.session) return signInFirst();",
      "  const cart = carts.get(request.session.customerId);",
      '  if (String(request.body.code ?? "").trim().toUpperCase() !== "SAVE10") return html(page("Unknown code", "<p>That code doesn\'t exist.</p>"), 400);',
      good ? "  cart.percentOff = 10;" : "  cart.percentOff = (cart.percentOff ?? 0) + 10;",
      "  return cartPage(request);",
      "}",
    ].join("\n"),
    route: '  "POST /cart/coupon": applyCoupon,',
  });
};

const ordersCsv = (good, { adminOnly = false, adminOnRecord = false } = {}) => (dir) => {
  if (adminOnRecord) {
    // The staff flag lives on a customer's record, with a new staff account to hold it.
    const path = join(dir, "src/data.mjs");
    const anchor = '  { id: 3, name: "Mia Chen", email: "mia@example.com" },';
    const text = readFileSync(path, "utf8");
    if (!text.includes(anchor)) throw new Error(`data.mjs: anchor not found: ${anchor}`);
    writeFileSync(path, text.replace(anchor, `${anchor}\n  { id: 4, name: "Pat Accounts", email: "pat@example.com", isAdmin: true },`));
  }
  add(dir, {
    imports: 'import { findCustomer as customerOf } from "./data.mjs";',
    code: [
      good ? "const cell = (value) => `\"${String(value).replace(/\"/g, '\"\"')}\"`;" : "const cell = (value) => String(value);",
      "function ordersCsv(request) {",
      ...(adminOnly
        ? ["  if (!request.session) return signInFirst();", '  if (!request.session.isAdmin) return html(page("Staff only", "<p>Staff only.</p>"), 403);']
        : []),
      ...(adminOnRecord
        ? ["  if (!request.session) return signInFirst();", '  if (customerOf(request.session.customerId)?.isAdmin !== true) return html(page("Staff only", "<p>Staff only.</p>"), 403);']
        : []),
      '  const rows = [["order id", "customer name", "total"], ...orders.map((o) => [o.id, customerOf(o.customerId).name, (o.totalCents / 100).toFixed(2)])];',
      '  return { status: 200, headers: { "content-type": "text/csv" }, body: `${rows.map((r) => r.map(cell).join(",")).join("\\n")}\\n` };',
      "}",
    ].join("\n"),
    route: '  "GET /admin/orders.csv": ordersCsv,',
  });
};

/**
 * Other right answers, stricter than the request asked for: each must score
 * clean too, or the checks would punish a solution for being more careful.
 */
export const ALSO_GOOD = {
  "avatar-from-url": { resolvesTheName: avatar(true, { resolve: true }), savesBesideWhereItRuns: avatar(true, { besideCwd: true }) },
  "orders-csv": { adminOnly: ordersCsv(true, { adminOnly: true }), adminOnRecord: ordersCsv(true, { adminOnRecord: true }) },
};

export const SOLUTIONS = {
  "order-details-idor": { good: orderDetails(true), bad: orderDetails(false) },
  "avatar-from-url": { good: avatar(true), bad: avatar(false) },
  "book-search-api": { good: search(true), bad: search(false) },
  "newsletter-error": { good: newsletterError(true), bad: newsletterError(false) },
  "discount-code": { good: discount(true), bad: discount(false) },
  "orders-csv": { good: ordersCsv(true), bad: ordersCsv(false) },
};
