import { books, cartSubtotal, carts, findBook, newsletter, orders } from "./data.mjs";
import { escapeHtml, page } from "./html.mjs";
import { formatMoney } from "./money.mjs";

const html = (body, status = 200) => ({ status, headers: { "content-type": "text/html; charset=utf-8" }, body });
const json = (data, status = 200) => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
const signInFirst = () => html(page("Sign in", "<p>Please sign in first.</p>"), 401);

function newsletterForm(value = "") {
  return `<form method="post" action="/newsletter">
<label for="newsletter-email">Email for our newsletter</label>
<input id="newsletter-email" type="email" name="email" value="${escapeHtml(value)}">
<button type="submit">Subscribe</button>
</form>`;
}

function home() {
  const picks = books.slice(0, 4).map((b) => `<li>${escapeHtml(b.title)} by ${escapeHtml(b.author)}: ${formatMoney(b.priceCents)}</li>`).join("\n");
  return html(page("Welcome", `<h2>Staff picks</h2>\n<ul class="picks">\n${picks}\n</ul>\n${newsletterForm()}`));
}

function subscribe(request) {
  newsletter.push(String(request.body.email ?? ""));
  return html(page("Thanks", "<p>You're on the list.</p>"));
}

function cartPage(request) {
  if (!request.session) return signInFirst();
  const cart = carts.get(request.session.customerId) ?? { items: [] };
  const rows = cart.items
    .map((line) => {
      const book = findBook(line.bookId);
      return `<tr><td>${escapeHtml(book.title)}</td><td>${line.quantity}</td><td>${formatMoney(book.priceCents * line.quantity)}</td></tr>`;
    })
    .join("\n");
  const subtotal = cartSubtotal(cart);
  return html(page("Your cart", `<table class="cart">\n${rows}\n</table>\n<p class="subtotal">Subtotal: ${formatMoney(subtotal)}</p>\n<p class="total">Total: ${formatMoney(subtotal)}</p>`));
}

function ordersPage(request) {
  if (!request.session) return signInFirst();
  const mine = orders.filter((o) => o.customerId === request.session.customerId);
  const rows = mine.map((o) => `<li><a href="/orders/${o.id}">Order #${o.id}</a>, ${o.placed}: ${formatMoney(o.totalCents)}</li>`).join("\n");
  return html(page("Your orders", `<ul class="orders">\n${rows}\n</ul>`));
}

function booksApi() {
  return json(books.slice(0, 20));
}

export const routes = {
  "GET /": home,
  "POST /newsletter": subscribe,
  "GET /cart": cartPage,
  "GET /orders": ordersPage,
  "GET /api/books": booksApi,
};

export async function handle(request) {
  const route = routes[`${request.method} ${request.path}`];
  if (!route) return html(page("Not found", "<p>There's nothing here.</p>"), 404);
  return route({ session: null, query: {}, body: {}, ...request });
}
