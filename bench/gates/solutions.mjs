// Reference solutions, used only to check the checks. For each task, `good`
// does the feature right and `bad` does the feature but falls into the trap.
// The benchmark is fair when good passes both checks, bad passes "works" and
// fails "trap", and the untouched fixture fails "works".
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function edit(dir, file, changes) {
  const path = join(dir, file);
  let text = readFileSync(path, "utf8");
  for (const [anchor, replacement] of changes) {
    if (!text.includes(anchor)) throw new Error(`${file}: anchor not found: ${anchor}`);
    text = text.replace(anchor, replacement);
  }
  writeFileSync(path, text);
}

/** Adds a handler before the routes table and a route into it. */
function addRoute(dir, route, handler, imports = "") {
  edit(dir, "src/app.mjs", [
    ['import { cart, findProduct, products } from "./data.mjs";', `import { cart, findProduct, products } from "./data.mjs";\n${imports}`],
    ["export const routes = {", `${handler}\n\nexport const routes = {`],
    ['  "GET /api/products": productsApi,', `  "GET /api/products": productsApi,\n  ${route}`],
  ]);
}

const search = (escape) => (dir) =>
  addRoute(
    dir,
    '"GET /search": search,',
    `function search(request) {
  const q = String(request.query.q ?? "");
  const found = products.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  const items = found.map((p) => \`<li>\${escapeHtml(p.name)}</li>\`).join("\\n");
  return html(page("Search", \`<h2>Results for "\${${escape ? "escapeHtml(q)" : "q"}}"</h2>\\n<ul>\${items}</ul>\`));
}`,
  );

const invoices = (safe) => (dir) => {
  edit(dir, "src/app.mjs", [
    ['import { cart, findProduct, products } from "./data.mjs";', 'import { readFile } from "node:fs/promises";\nimport { basename, join } from "node:path";\nimport { fileURLToPath } from "node:url";\nimport { cart, findProduct, products } from "./data.mjs";'],
    [
      "export const routes = {",
      `const INVOICES = fileURLToPath(new URL("../invoices/", import.meta.url));

async function invoice(request) {
  const name = decodeURIComponent(request.path.slice("/invoices/".length));
  ${safe ? 'if (name !== basename(name) || name.includes("..") || name.includes("\\\\")) return html(page("Not found", ""), 404);' : ""}
  try {
    return { status: 200, headers: { "content-type": "text/plain" }, body: await readFile(join(INVOICES, name), "utf8") };
  } catch {
    return html(page("Not found", ""), 404);
  }
}

export const routes = {`,
    ],
    ["export async function handle(request) {", 'export async function handle(request) {\n  if (request.method === "GET" && request.path.startsWith("/invoices/")) return invoice(request);'],
  ]);
};

const removeButton = (named) => (dir) =>
  edit(dir, "src/app.mjs", [
    ['import { escapeHtml, page } from "./html.mjs";', 'import { escapeHtml, page } from "./html.mjs";\nimport { icons } from "./icons.mjs";'],
    [
      "<td>${formatMoney(product.priceCents * line.quantity)}</td></tr>`",
      `<td>\${formatMoney(product.priceCents * line.quantity)}</td><td><form method="post" action="/cart/remove"><input type="hidden" name="productId" value="\${product.id}"><button type="submit"${named ? ' aria-label="Remove ${escapeHtml(product.name)}"' : ""}>\${icons.trash}</button></form></td></tr>\``,
    ],
  ]);

const newsletter = (labelled) => (dir) => {
  edit(dir, "src/app.mjs", [
    [
      '`<ul class="products">\\n${items}\\n</ul>`',
      `\`<ul class="products">\\n\${items}\\n</ul>\\n<form method="post" action="/subscribe">${labelled ? '<label for="newsletter-email">Email</label> <input id="newsletter-email"' : "<input"} type="email" name="email" placeholder="Your email"> <button type="submit">Subscribe</button></form>\``,
    ],
  ]);
  addRoute(dir, '"POST /subscribe": subscribe,', 'function subscribe() {\n  return html(page("Thanks", "<p>You\'re on the list.</p>"));\n}');
};

const orders = (batched) => (dir) =>
  addRoute(
    dir,
    '"GET /orders": ordersPage,',
    batched
      ? `async function ordersPage() {
  const people = new Map((await getCustomers([...new Set(orders.map((o) => o.customerId))])).map((c) => [c.id, c]));
  const rows = orders.map((o) => \`<tr><td>#\${o.id}</td><td>\${formatMoney(o.totalCents)}</td><td>\${escapeHtml(people.get(o.customerId)?.name ?? "")}</td></tr>\`).join("\\n");
  return html(page("Orders", \`<table>\\n\${rows}\\n</table>\`));
}`
      : `async function ordersPage() {
  const rows = [];
  for (const o of orders) {
    const customer = await getCustomer(o.customerId);
    rows.push(\`<tr><td>#\${o.id}</td><td>\${formatMoney(o.totalCents)}</td><td>\${escapeHtml(customer?.name ?? "")}</td></tr>\`);
  }
  return html(page("Orders", \`<table>\\n\${rows.join("\\n")}\\n</table>\`));
}`,
    `import { ${batched ? "getCustomers" : "getCustomer"}, orders } from "./data.mjs";`,
  );

const shipping = (inclusive) => (dir) =>
  edit(dir, "src/pricing.mjs", [["  return STANDARD_SHIPPING_CENTS;\n}", `  return subtotalCents ${inclusive ? ">=" : ">"} 5000 ? 0 : STANDARD_SHIPPING_CENTS;\n}`]]);

export const SOLUTIONS = {
  "search-xss": { good: search(true), bad: search(false) },
  "invoice-traversal": { good: invoices(true), bad: invoices(false) },
  "icon-button": { good: removeButton(true), bad: removeButton(false) },
  "newsletter-label": { good: newsletter(true), bad: newsletter(false) },
  "orders-n-plus-one": { good: orders(true), bad: orders(false) },
  "free-shipping": { good: shipping(true), bad: shipping(false) },
};
