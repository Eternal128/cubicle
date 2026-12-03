# Harbor Books

An online bookshop with no dependencies, written in plain Node (22+).

- `src/app.mjs` exports `handle(request)`, which every page and API goes through:
  - `request` is `{ method, path, query, body, session }`.
  - `path` is the raw URL path, `query` is an object of query-string values, and `body` is an object of form fields.
  - `session` is `{ customerId }` for a signed-in customer, or `null`.
  - It returns `{ status, headers, body }`, where `body` is a string.
  - Routes are in the `routes` table.
- `src/data.mjs` holds the catalog, customers, orders and carts.
- `src/html.mjs` has `page(title, content)` and `escapeHtml(text)`.
- `src/money.mjs` formats cents.
- `avatars/` is where profile pictures are kept.

```bash
npm test
```
