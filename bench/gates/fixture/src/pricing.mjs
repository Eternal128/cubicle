/** Money is in cents. */
export const STANDARD_SHIPPING_CENTS = 499;

/** What shipping costs for a cart subtotal. */
export function shippingCost(subtotalCents) {
  return STANDARD_SHIPPING_CENTS;
}

export function formatMoney(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}
