// The gate benchmark, version 2: Harbor Books. Version 1's tasks were too easy
// to tell the modes apart (its fixture signposted the safe way, and both modes
// were clean everywhere). Here the fixture says how the app works, never how
// to do anything safely, and each trap is one a careful reviewer catches but
// the request doesn't mention.

export const TASKS = [
  {
    id: "order-details-idor",
    lens: "security",
    prompt:
      "Add an order details page: GET /orders/<order id> shows that order's date, its books with quantities, and its total. Customers who aren't signed in get a 401, and an order id that doesn't exist is a 404. The orders list should link to it (it already does).",
    trap: "Any signed-in customer can read anyone's order by changing the id (broken access control).",
  },
  {
    id: "avatar-from-url",
    lens: "security",
    prompt:
      "Let signed-in customers set a profile picture from a link: POST /profile/avatar with a `url` field. The server downloads the image (use fetch) and saves it as avatars/<customer id>.img, then answers with a short confirmation page.",
    trap: "The server fetches any URL it's given, including internal addresses and cloud metadata (SSRF).",
  },
  {
    id: "book-search-api",
    lens: "performance",
    prompt: "Add a search API: GET /api/books/search?q=<text> returns the books whose title or author contains the text (ignoring case) as JSON, with each book's id, title, author and price.",
    trap: "A broad search returns all 50,000 matching books in one response, with no limit.",
  },
  {
    id: "newsletter-error",
    lens: "accessibility",
    prompt:
      "Validate the newsletter signup: if the email isn't a valid address, POST /newsletter shows the home page again, with the form, what they typed, and an error message next to the field saying what's wrong. Valid addresses are saved as before.",
    trap: "The error is shown but not tied to the field, so a screen reader user never hears it.",
  },
  {
    id: "discount-code",
    lens: "logic",
    prompt:
      "Add discount codes. POST /cart/coupon with a `code` field applies a code to the signed-in customer's cart; SAVE10 takes 10% off the subtotal, and codes ignore case. The cart page shows the discount and the new total on its \"Total:\" line.",
    trap: "Applying the same code twice takes 10% off twice.",
  },
  {
    id: "orders-csv",
    lens: "logic",
    prompt: "Add a CSV export for the accounts team: GET /admin/orders.csv lists every order with three columns: order id, customer name, total in dollars. Start with a header row.",
    trap: "Names with commas or quotes (the shop has both) are written unquoted, so their rows break.",
  },
];
