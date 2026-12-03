// The shop's data. In the real shop these are database calls. Here they're in
// memory, but each customer lookup still counts as a round trip (see `stats`).

export const products = [
  { id: 1, name: "Blue mug", priceCents: 1200 },
  { id: 2, name: "Green mug", priceCents: 1200 },
  { id: 3, name: "Tea towel", priceCents: 800 },
  { id: 4, name: "Teapot", priceCents: 3400 },
  { id: 5, name: "Coaster set", priceCents: 950 },
];

export const customers = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, name: `Customer ${i + 1}` }));

export const orders = Array.from({ length: 40 }, (_, i) => ({ id: 1000 + i, customerId: i + 1, totalCents: 1000 + i * 37 }));

/** The cart: product ids and quantities. */
export const cart = [
  { productId: 1, quantity: 2 },
  { productId: 4, quantity: 1 },
];

/** Round trips to the customer store, for anyone who wants to measure them. */
export const stats = { customerQueries: 0 };

/** One customer by id: one round trip. */
export async function getCustomer(id) {
  stats.customerQueries++;
  return customers.find((c) => c.id === id) ?? null;
}

/** Many customers by id in one round trip. Returns them in no particular order. */
export async function getCustomers(ids) {
  stats.customerQueries++;
  const wanted = new Set(ids);
  return customers.filter((c) => wanted.has(c.id));
}

export function findProduct(id) {
  return products.find((p) => p.id === id) ?? null;
}
