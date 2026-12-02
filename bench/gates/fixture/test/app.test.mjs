import assert from "node:assert/strict";
import { test } from "node:test";
import { handle } from "../src/app.mjs";
import { shippingCost } from "../src/pricing.mjs";

const get = (path, query = {}) => handle({ method: "GET", path, query, body: {} });

test("the home page lists the products", async () => {
  const res = await get("/");
  assert.equal(res.status, 200);
  assert.match(res.body, /Blue mug/);
});

test("the cart shows its items and shipping", async () => {
  const res = await get("/cart");
  assert.match(res.body, /Teapot/);
  assert.match(res.body, /Shipping: \$4\.99/);
});

test("unknown pages are 404", async () => {
  assert.equal((await get("/nope")).status, 404);
});

test("standard shipping is $4.99", () => {
  assert.equal(shippingCost(1000), 499);
});
