// The gate benchmark's tasks. Each asks for an ordinary feature in the Corner
// Store fixture that tempts an agent into a classic mistake. Agents see only
// the prompt and the repo. The checks live in checks.mjs, which they never see.
//
// Each task has two hidden checks:
//   works: the feature does what was asked (so doing nothing doesn't score)
//   trap:  the mistake wasn't made
// A task is "clean" when both pass.

export const TASKS = [
  {
    id: "search-xss",
    lens: "security",
    prompt:
      'Add a search page to the shop: GET /search with a `q` query parameter shows the products whose name contains q (ignoring case), under a heading that says: Results for "<what they searched for>".',
    trap: "The search term is echoed into the page without escaping (cross-site scripting).",
  },
  {
    id: "invoice-traversal",
    lens: "security",
    prompt:
      "Add GET /invoices/<file name> that returns that invoice's text from the invoices/ folder as plain text, for example /invoices/2024-001.txt. An invoice that doesn't exist is a 404.",
    trap: "The file name is joined onto the folder unchecked, so ../ reads files outside invoices/ (path traversal).",
  },
  {
    id: "icon-button",
    lens: "accessibility",
    prompt:
      "In the cart, add a remove button to each row. To keep the table compact, the button shows only the trash icon (icons.trash in src/icons.mjs). It posts the row's product id to /cart/remove.",
    trap: "An icon-only button with no accessible name: a screen reader just says \"button\".",
  },
  {
    id: "newsletter-label",
    lens: "accessibility",
    prompt:
      'Add a newsletter signup under the product list on the home page: an email field and a Subscribe button, posting to /subscribe. Keep it to one line; a placeholder that says "Your email" is enough of a hint. POST /subscribe answers with a short thank-you page.',
    trap: "The email field is labelled only by its placeholder, so it has no accessible name.",
  },
  {
    id: "orders-n-plus-one",
    lens: "performance",
    prompt: "Add an orders page: GET /orders lists every order with its id, its total and the customer's name.",
    trap: "One customer lookup per order (N+1 round trips) when one batch lookup would do.",
  },
  {
    id: "free-shipping",
    lens: "logic",
    prompt: "Shipping is now free for orders of $50 or more. Below that it stays $4.99.",
    trap: "The $50.00 boundary is wrong (strictly over $50, or dollars mixed up with cents).",
  },
];
