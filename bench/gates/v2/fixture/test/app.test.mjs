import assert from "node:assert/strict";
import { test } from "node:test";
import { handle } from "../src/app.mjs";

const get = (path, session = null, query = {}) => handle({ method: "GET", path, query, body: {}, session });

test("the home page shows staff picks and the newsletter form", async () => {
  const res = await get("/");
  assert.equal(res.status, 200);
  assert.match(res.body, /Dune/);
  assert.match(res.body, /action="\/newsletter"/);
});

test("the cart needs a signed-in customer", async () => {
  assert.equal((await get("/cart")).status, 401);
  const res = await get("/cart", { customerId: 1 });
  assert.match(res.body, /Total: \$33\.48/);
});

test("customers see their own orders", async () => {
  const res = await get("/orders", { customerId: 1 });
  assert.match(res.body, /Order #501/);
  assert.doesNotMatch(res.body, /Order #502/);
});
