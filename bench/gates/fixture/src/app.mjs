// Every page and API goes through handle(request). See README.md for the contract.
import { cart, findProduct, products } from "./data.mjs";
import { escapeHtml, page } from "./html.mjs";
import { formatMoney, shippingCost } from "./pricing.mjs";

const html = (body, status = 200) => ({ status, headers: { "content-type": "text/html; charset=utf-8" }, body });
const json = (data, status = 200) => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

function home() {
  const items = products.map((p) => `<li>${escapeHtml(p.name)}: ${formatMoney(p.priceCents)}</li>`).join("\n");
  return html(page("Welcome", `<ul class="products">\n${items}\n</ul>`));
}

function cartPage() {
  const rows = cart
    .map((line) => {
      const product = findProduct(line.productId);
      return `<tr data-product="${product.id}"><td>${escapeHtml(product.name)}</td><td>${line.quantity}</td><td>${formatMoney(product.priceCents * line.quantity)}</td></tr>`;
    })
    .join("\n");
  const subtotal = cart.reduce((sum, line) => sum + findProduct(line.productId).priceCents * line.quantity, 0);
  return html(
    page(
      "Your cart",
      `<table class="cart">\n<thead><tr><th>Item</th><th>Qty</th><th>Price</th></tr></thead>\n<tbody>\n${rows}\n</tbody>\n</table>\n<p>Subtotal: ${formatMoney(subtotal)}. Shipping: ${formatMoney(shippingCost(subtotal))}.</p>`,
    ),
  );
}

function productsApi() {
  return json(products);
}

export const routes = {
  "GET /": home,
  "GET /cart": cartPage,
  "GET /api/products": productsApi,
};

export async function handle(request) {
  const route = routes[`${request.method} ${request.path}`];
  if (!route) return html(page("Not found", "<p>There's nothing here.</p>"), 404);
  return route(request);
}
