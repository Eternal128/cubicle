const FAMOUS = [
  { title: "Dune", author: "Frank Herbert", priceCents: 1099 },
  { title: "The Left Hand of Darkness", author: "Ursula K. Le Guin", priceCents: 999 },
  { title: "Beloved", author: "Toni Morrison", priceCents: 1299 },
  { title: "The Remains of the Day", author: "Kazuo Ishiguro", priceCents: 1150 },
];

/** The whole catalog: a few you'll know, and the rest of the shelves. */
export const books = [
  ...FAMOUS.map((b, i) => ({ id: i + 1, ...b })),
  ...Array.from({ length: 50_000 }, (_, i) => ({ id: FAMOUS.length + i + 1, title: `Harbor Book ${i + 1}`, author: `Author ${(i % 900) + 1}`, priceCents: 500 + (i % 40) * 50 })),
];

export const customers = [
  { id: 1, name: "Okafor, Ada", email: "ada@example.com" },
  { id: 2, name: 'Sam "Sparrow" Lee', email: "sam@example.com" },
  { id: 3, name: "Mia Chen", email: "mia@example.com" },
];

export const orders = [
  { id: 501, customerId: 1, placed: "2026-11-02", items: [{ bookId: 1, quantity: 1 }], totalCents: 1099 },
  { id: 502, customerId: 2, placed: "2026-11-05", items: [{ bookId: 3, quantity: 2 }], totalCents: 2598 },
  { id: 503, customerId: 1, placed: "2026-11-20", items: [{ bookId: 2, quantity: 1 }], totalCents: 999 },
  { id: 504, customerId: 3, placed: "2026-11-28", items: [{ bookId: 4, quantity: 1 }], totalCents: 1150 },
];

/** Each customer's cart: book ids and quantities. */
export const carts = new Map([
  [1, { items: [{ bookId: 1, quantity: 2 }, { bookId: 4, quantity: 1 }] }],
  [2, { items: [{ bookId: 2, quantity: 1 }] }],
  [3, { items: [] }],
]);

export const newsletter = [];

export function findBook(id) {
  return books[id - 1] ?? null;
}

export function findCustomer(id) {
  return customers.find((c) => c.id === id) ?? null;
}

export function cartSubtotal(cart) {
  return cart.items.reduce((sum, line) => sum + findBook(line.bookId).priceCents * line.quantity, 0);
}
