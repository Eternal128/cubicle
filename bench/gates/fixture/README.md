# Corner Store

A tiny online shop with no dependencies, written in plain Node (22+).

## How it's built

- `src/app.mjs` exports `handle(request)`, which every page and API goes through:
  - `request` is `{ method, path, query, body }`. `path` is the raw URL path, `query` is an object of query-string values, and `body` is an object of form fields.
  - It returns `{ status, headers, body }`, where `body` is a string (HTML or JSON).
  - Routes are in the `routes` table in `src/app.mjs`.
- `src/data.mjs` holds the shop's data and the functions to read it.
  - Customer lookups are slow (each one is a database round trip in the real shop), so use `getCustomers(ids)` to fetch many at once.
- `src/html.mjs` has `page(title, content)` and `escapeHtml(text)`.
- `src/icons.mjs` has inline SVG icons.
- `src/pricing.mjs` has the pricing rules. Money is in **cents** (integers).
- `invoices/` holds invoice text files.
- `src/server.mjs` serves `handle` over HTTP: `node src/server.mjs`.

## Tests

```bash
npm test
```
