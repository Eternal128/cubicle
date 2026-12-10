---
name: database-design
description: Gives concrete rules for schemas, indexes, queries, transactions and lock-safe migrations, Postgres first with SQLite and MySQL differences. For the backend builder and, read-only, the performance auditor and code reviewer. Use when a change adds or alters a table, column, index, query, transaction or migration.
---

# Database Design

> Cubicle's edition of `postgresql-table-design`, `sql-optimization-patterns`, the `sql-migrations` command and the database agents from wshobson/agents (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

`performance-optimization` covers caching and pools; `api-and-interface-design` covers idempotency keys.

## When to use

A task, or a diff you review, adds or changes a table, column, constraint, index, query, transaction or migration.

## Before you start

1. `get_my_task`. Note the tables and queries the task touches.
2. Find the engine and version: ORM schema, migrations folder, compose file, example config. Never open `.env`.
3. Find the migration tool, its file naming, whether it has down migrations, and the command that runs them.
4. Read the schema of each table you touch and every query that reads it. Those must keep working.

## 1. Schema rules

| Concern | Rule |
|---|---|
| Primary key | `bigint generated always as identity`, not `serial`. UUID (v7 for index locality) only when ids are made outside the database or must not be guessable. |
| Foreign keys | Declared in the database, with an explicit `ON DELETE` (`restrict` unless you mean `cascade`). Index the referencing column yourself. |
| Nullability | `NOT NULL` by default. A nullable column needs a stated meaning for NULL ("not yet shipped"). |
| Constraints | Every rule the code checks also lives in the database: `UNIQUE` for "must not exist twice", `CHECK` for ranges and allowed values. Code gives the friendly error; the constraint stops two requests that both read "no row" from both inserting. |
| Money | Integer minor units (`amount_cents bigint`) or `numeric(12,2)`, plus a `currency char(3)` column. Never `float`, `real`, `double` or the Postgres `money` type. |
| Time | `timestamptz` for moments, not `timestamp`. `date` for calendar dates like a birthday. `created_at timestamptz NOT NULL DEFAULT now()`. |
| Text | `text` plus `CHECK (length(col) <= n)`. Case-insensitive email: unique index on `lower(email)`. |
| Enums | `text` plus `CHECK (status IN (...))` or a lookup table. Native enums only for fixed sets: removing a value is hard. |
| JSON | `jsonb`, only for optional attributes you don't filter on. A key you filter or join on becomes a column. |
| Unique and NULL | `UNIQUE` lets many NULLs through. Use `NULLS NOT DISTINCT` (Postgres 15+) or a partial unique index. With soft deletes, uniqueness needs `WHERE deleted_at IS NULL`. |
| Shape | `snake_case` names. 3NF; denormalise only for a read shown to be slow, and say how the copy stays in sync. |

**What differs outside Postgres**

| | MySQL (InnoDB) | SQLite |
|---|---|---|
| FK index | Created for you | Not created. FKs are off unless each connection runs `PRAGMA foreign_keys = ON` |
| Time | `DATETIME` has no zone: store UTC by convention. `TIMESTAMP` ends in 2038 | No date type: ISO-8601 UTC text or integer epoch ms, one format everywhere |
| Types | `DECIMAL(12,2)` for money, `utf8mb4` not `utf8` | Stores any value in any column unless the table is `STRICT` (3.37+) |
| CHECK | Enforced only from 8.0.16 | Enforced |
| DDL in a transaction | No: each DDL commits on its own, so a failed migration leaves half a change | Yes, but changing a column's type or constraints needs a table rebuild |

## 2. Indexes

- **Name the query.** For each new query, write which index serves it. An index with no query is only write cost.
- **Always index:** FK columns (Postgres, SQLite), frequent equality filters, and each paginated list's sort.
- **Composite order:** equality columns first, then the one range or sort column. `(tenant_id, status, created_at)` serves `WHERE tenant_id = $1 AND status = $2 ORDER BY created_at`. It does not serve `WHERE status = $1` alone (leftmost prefix). An index on `(a, b)` makes one on `(a)` redundant.
- **Partial** for a small hot subset: `CREATE INDEX ON jobs (run_at) WHERE status = 'pending'`. The query must repeat the same predicate.
- **Covering** (Postgres 11+): `CREATE INDEX ON users (email) INCLUDE (name)` gives a hot read an index-only scan.
- **Expression** indexes only match the identical expression: an index on `lower(email)` needs `WHERE lower(email) = $1`.
- **What stops an index being used:** a function on the column, comparing a text column to a number, a leading wildcard `LIKE '%x'`, `OR` across different columns.
- **Write cost:** each insert writes every index; each update writes those on changed columns. On insert-heavy tables (events, logs) justify each one.
- An index is a guess until a query plan shows it used. Read plans only from a local or test database.

## 3. Query rules

- **N+1:** load related rows in one query: a join, or `WHERE parent_id = ANY($1)` (Postgres) or `IN (...)`, or the ORM's eager load. Prove it with a test that counts queries.
- **Select the columns you use.** `SELECT *` fetches large columns and sends new sensitive columns along.
- **Every list has a `LIMIT` and a deterministic `ORDER BY`** that ends in a unique column (`ORDER BY created_at DESC, id DESC`).
- **Keyset pagination** for anything that grows:
  ```sql
  SELECT id, title, created_at FROM posts
  WHERE (created_at, id) < ($1, $2)
  ORDER BY created_at DESC, id DESC
  LIMIT 20;
  -- served by: CREATE INDEX ON posts (created_at DESC, id DESC);
  ```
  `OFFSET 100000` reads and drops 100,000 rows, and inserts between pages make it skip or repeat items. Send the cursor as an opaque string. Fetch `LIMIT n + 1` to learn if a next page exists; `COUNT(*)` scans the table in Postgres.
- **Bulk writes:** one multi-row `INSERT` or `COPY`, not a loop of single inserts. An upsert's `ON CONFLICT (a, b)` needs a unique index on exactly `(a, b)`.
- **No outside calls inside a transaction** (HTTP, email, queue, LLM): it holds locks and a pooled connection for the whole call.

## 4. Transactions and isolation

- Defaults: Postgres Read Committed, MySQL InnoDB Repeatable Read, SQLite serialisable (one writer at a time).
- **Read-modify-write loses updates** at the default levels (two requests read balance 100, both write 90). Fixes, simplest first:
  1. One atomic statement: `UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1`, then check the affected row count.
  2. A row lock: `SELECT ... FOR UPDATE` inside the transaction.
  3. Optimistic: a `version` column, `WHERE id = $1 AND version = $2`, retry when 0 rows change.
  4. `SERIALIZABLE`, retrying the whole transaction on SQLSTATE `40001`.
- **Check-then-insert races:** rely on the unique constraint. Insert, and treat SQLSTATE `23505` (MySQL error 1062) as "already exists", or use `ON CONFLICT DO NOTHING`.
- **Deadlocks** (`40P01`): lock rows in one fixed order (sorted ids); keep transactions short.
- A retry re-runs the whole transaction, never one statement. `backend-reliability` covers backoff.

## 5. Safe migrations

1. **One change per migration.** Schema changes and data backfills are separate migrations.
2. **Never edit a migration that has run anywhere.** Add a new one.
3. **Reversible.** Write the down migration. If it can't restore data (a dropped column), say so in the PR body.
4. **Expand, then contract.** Old and new code run at once during a deploy; each migration must work with both. A rename: add the new column, write both, backfill, read the new one, stop writing the old, drop it in a later task.
5. **Don't lock a big table** (Postgres):

   | Change | Locks the table | Safe way |
   |---|---|---|
   | Add index | `CREATE INDEX` blocks writes | `CREATE INDEX CONCURRENTLY`, outside a transaction. A failed build leaves an INVALID index: drop it, retry |
   | Add column | A volatile default (`now()`, `random()`) rewrites every row | Nullable, or a constant default (instant on 11+) |
   | Make column NOT NULL | `SET NOT NULL` scans under an exclusive lock | `CHECK (col IS NOT NULL) NOT VALID`, then `VALIDATE CONSTRAINT`, then `SET NOT NULL` (12+ skips the scan) |
   | Add FK or CHECK | Validates while locking | Add it `NOT VALID`, validate in a second statement |
   | Add unique | `ADD UNIQUE` blocks writes while it builds | `CREATE UNIQUE INDEX CONCURRENTLY`, then `ADD CONSTRAINT ... USING INDEX` |
   | Change type | Rewrites the table | New column, backfill, switch |
   | Drop column | Breaks code that still reads it | Stop reading it in an earlier deploy |

   MySQL: add `ALGORITHM=INPLACE, LOCK=NONE` so it errors instead of copying the table.
6. **Fail fast on locks.** Start a Postgres migration with `SET lock_timeout = '5s'`: it fails instead of queueing behind a long query while all traffic queues behind it.
7. **Backfill in batches** of about 1,000 to 10,000 rows, walked by primary key (`WHERE id > $1 ORDER BY id LIMIT 10000`), each batch its own transaction, with a short pause between (the source uses 100 ms). Make it rerunnable: `WHERE new_col IS NULL`.

## If you're building

- Write migrations with the project's tool and naming. Run them only against a local or test database, with the project's command: up, then down, then up again.
- Tests: the database rejects a bad row; a query count per list; keyset pages with tied `created_at` values and an insert between pages; two concurrent writers on any read-modify-write.
- PR body: each new query and the index that serves it; each migration with the lock it takes, its batch size and whether it reverses; and which contract steps are left for a follow-up task.
- `ask_human` (options, recommendation first) and end your turn before: dropping data, a change needing several deploys, a new extension, or a new isolation level.

## If you're reviewing (read-only)

You read; you never edit or run anything. Use axis `correctness` for data integrity and `performance` for indexes and queries.

- `critical`: data loss with no stated decision; money in a float; a migration that rewrites or exclusively locks a large table; a contract step shipped with its expand step.
- `required`: a rule enforced only in code where two writers can race; an FK with no index (Postgres, SQLite); a list with no `LIMIT` or a non-unique `ORDER BY`; an N+1 on a request path; an edited old migration; no down migration and no reason given; `timestamp` without time zone; an outside call inside a transaction; a backfill in one statement.
- `optional`: `SELECT *`, a redundant index, `OFFSET` on a growing table, a native enum for a changing set.
- Write impact as likely, with its reason ("`CREATE INDEX` on `orders` blocks checkout writes until it finishes"). Quote no timing you didn't see in a plan or test. Old problems get `outsideTask: true`.

## Red flags

- "The app validates it." Two requests at once, or a script, bypass the app.
- "It's a small table." Say how big it is in production, or treat it as big.

## Done when

- **Builder:** `open_pull_request` with the migration and test commands in `tested.commands`, and the query-to-index and lock notes in the body.
- **Reviewer or auditor:** `submit_review` with file and line on each finding, likely impact, anything that needs a real query plan named as unverified, and a `doneWell`.
