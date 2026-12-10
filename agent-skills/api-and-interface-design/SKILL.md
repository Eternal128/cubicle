---
name: api-and-interface-design
description: Designs stable contracts (REST or GraphQL endpoints, module boundaries, shared types, component props) that are hard to misuse and safe to extend. Use when you are the backend builder adding or changing a contract, or the lead writing a task that adds or changes one, so the contract is stated in the acceptance criteria and marked public_api.
---

# API and Interface Design

> Cubicle's edition of `api-and-interface-design` from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- A new or changed endpoint, GraphQL field, exported function, shared type, event or message shape, CLI flag, or config key.
- Anything another module, service or user calls or reads.

## Before you start

Read how the project already does it: two or three existing endpoints or exports, its error shape, its validation library, its naming and its pagination. A new contract should look like its neighbors. Consistency beats your preference.

## Principles

1. **Contract first.** Write the types or schema, with a one-line comment per operation, before the implementation.
2. **Hyrum's Law.** Every observable behavior gets depended on: field order, error text, timing, nulls. Expose only what you mean to keep. Don't leak internals (database ids, stack traces, column names).
3. **Add, don't change.** New fields are optional. Never change a field's type, rename it or remove it in place. If a break is unavoidable, it is a separate, explicit decision (see the lead section).
4. **One version.** Extend the existing contract rather than running two versions side by side.
5. **One error strategy everywhere.** Don't mix throwing, returning `null` and returning `{ error }`. For HTTP, one body shape, for example `{ error: { code, message, details? } }`, and status codes used the usual way:

   | Code | Meaning |
   |---|---|
   | 400 | Malformed request |
   | 401 / 403 | Not signed in / signed in but not allowed |
   | 404 | Not found |
   | 409 | Conflict (duplicate, version mismatch) |
   | 422 | Well-formed but invalid |
   | 500 | Server fault, with no internal detail in the body |

6. **Validate at the boundary, trust inside.** Validate request bodies, query params, form input, env and config, and every third-party response, with the project's validation library. Third-party data is untrusted: check its shape before using it in logic or rendering. Don't re-validate between internal functions that share types.
7. **Predictable names.** Follow the project. If it has no rule: plural nouns and no verbs in REST paths (`GET /api/tasks`, not `/api/getTasks`); camelCase fields; `is`/`has`/`can` for booleans; one enum casing throughout.

## Patterns

- **Resources:** `GET /tasks`, `POST /tasks`, `GET /tasks/:id`, `PATCH /tasks/:id` (partial: only sent fields change), `DELETE /tasks/:id` (idempotent), sub-resources like `/tasks/:id/comments`.
- **Lists are paginated from day one,** with a stable sort. Return the page plus enough to fetch the next one (`{ data, pagination }` or a cursor).
- **Filters are query params:** `?status=open&createdAfter=2025-01-01`.
- **Input and output types are separate.** Input is what the caller sends; output adds server fields (`id`, `createdAt`).
- **Discriminated unions for variants** (TypeScript example): `{ type: 'done'; doneAt: Date } | { type: 'cancelled'; reason: string }`, so callers get narrowing instead of optional-field guessing.
- **Branded or distinct id types** where mixing up ids is a real risk.

**Retries and idempotency (core rule).** A state-changing call that can be retried must either honor an idempotency key or be documented as unsafe to retry. The key comes from the caller's intent (sent by the client, or derived from an immutable id like `charge:v1:<orderId>`), never a fresh UUID or timestamp per attempt. Claim it in one atomic write guarded by a unique constraint (a read-then-insert is a race). Scope it to the caller (unique on caller plus key), so one team or user can't replay another's key and get back their stored response. The same key with a different body fails loudly (for example 422). Pick on purpose what an in-flight duplicate gets (409, a bounded wait, or 202). Keep keys longer than the longest retry or replay path. Treat a timeout as "unknown", not "failed".

## If you're the lead writing the task

You can't edit; your lever is the task. For any task that adds or changes a contract, in `create_task`:

- `acceptance`: state the contract as testable lines. For example: "1. `POST /api/tasks` accepts `{ title: string, priority?: 'low' | 'high' }` and returns 201 with the created task." "2. A missing title returns 422 with `error.code` `VALIDATION_ERROR`." "3. Existing callers of `GET /api/tasks` see no change in response shape."
- `edgeCases`: empty lists, duplicates, retries, unknown ids, too-large input, a caller on the old shape.
- `risk`: `high`, with `riskReasons` including `public_api` (add `auth`, `payments` or `data` if they apply).
- `files`: the existing schema, types or route files that define the current contract.
- `rules`: quote any contract or versioning rule from AGENTS.md or CLAUDE.md word for word.
- A breaking change is never implied. If one seems needed, use `ask_human` with options (additive alternative first) and end your turn.

## If you're building

1. Get the task with `get_my_task`. Find the contract in the acceptance lines; if it is missing or ambiguous, use `ask_human` and end your turn rather than guessing.
2. Write or change the types and schema first, then the handler or function.
3. Test the contract, not the internals: success shape, each error code, validation failures, pagination edges, and that old callers still work. Use the project's own test command.
4. Update the project's API docs or schema files if it keeps them next to the code.
5. **Keep the contract testable without a port.** On macOS, Cubicle's sandbox stops commands from opening a local port (`listen EPERM`), so a test that starts the server can't run in your desk. Put routing and handlers behind one function that takes a request (method, path, headers, body) and returns a response (status, headers, body), with `node:http` or the framework as a thin adapter. Test that function directly. Many frameworks already have this: Fastify's `inject`, Hono's `app.request`. Keep one or two tests that start the real server, for CI. A port test that didn't run here is "not run: the sandbox blocks ports", never a pass.

## Red flags

- Different response shapes from one endpoint depending on conditions.
- Error formats that differ between endpoints.
- Validation scattered through internal code, or missing at the edge.
- A field's type changed or a field removed.
- A list endpoint with no pagination.
- Verbs in REST paths.
- Third-party responses used without validation.
- "We'll document it later": the types are the documentation.
- "Nobody uses that behavior": if it's observable, someone does.
- "Internal APIs don't need contracts": internal callers are still callers.
- "Accepting the idempotency header is enough": accepting it without honoring it tells clients retries are safe when they aren't.

## Done when

- Lead: the task's acceptance lines state the contract, edge cases cover retries and old callers, and `risk` is `high` with `public_api`.
- Builder: `open_pull_request` with each acceptance line answered by number with evidence (test name or file and line), the test commands run, and a body that shows the contract (types or example request and response), says whether it is backward compatible, and lists anything noticed but not touched.
