---
name: postgres-performance
description: Gives Postgres speed rules ordered by impact, each with why and a before/after in SQL (indexes, RLS policy cost, pooling, N+1, keyset pagination, batch writes, short transactions, SKIP LOCKED queues, lock-friendly migrations) and how to read EXPLAIN. For the backend builder and the performance auditor. Use when a change adds or alters a Postgres query, index, policy, pool or job queue, or a task says a database path is slow.
---

# Postgres Performance

> Cubicle's edition of `supabase-postgres-best-practices` and its `references/` from supabase/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

`database-design` owns schema rules, isolation and the full table of safe migrations. `performance-optimization` owns caching, metric honesty and the measure-change-remeasure loop. This skill is the Postgres speed rules, most impact first. Fix a higher rule before a lower one.

## When to use

- You're the backend builder and the task touches a Postgres query, index, RLS policy, pool or queue.
- You're the performance auditor and the diff does.

## Before you start

1. `get_my_task`. List each query the change adds or alters, and the table it reads.
2. Find the schema (migrations, the ORM's schema file) and the indexes already on those tables. Never open `.env`.
3. With an ORM, work out the SQL it sends: an `include` may be a join or a second query; a relation read inside a loop is N+1.
4. Check whether the project uses row-level security (`enable row level security` in a migration). If not, skip rule 4.

## The rules, by impact

### 1. Index the columns you filter and join on (critical)

A filter on an unindexed column reads the whole table, and the cost grows with every row. Postgres does **not** index foreign keys for you, so joins and `on delete cascade` scan the child table.
```sql
-- before: seq scan of orders on every lookup and every customer delete
select id, total from orders where customer_id = $1;
-- after
create index orders_customer_id_idx on orders (customer_id);
```

### 2. Shape the index to the query (high)

- **Composite**: equality columns first, then one range or sort column. `(status, created_at)` serves `status = $1 and created_at > $2`, but not `created_at > $2` alone.
- **Partial**: when queries always filter the same subset, index only it. The query must repeat the predicate.
- **Covering**: `include` the selected columns so the read skips the table (index-only scan).
```sql
-- before: two single-column indexes over every row, combined per query
create index on orders (status);
create index on orders (created_at);
-- after
create index orders_pending_idx on orders (created_at) include (total) where status = 'pending';
```

### 3. Pick the index type the operator needs (high)

B-tree serves `=`, `<`, `>`, `between`, `in`, `is null` and sorting, and nothing below:

| Query | Index |
|---|---|
| `jsonb @>`, array `@>` | `using gin (col)`; `gin (col jsonb_path_ops)` if only `@>` (smaller) |
| `attributes->>'brand' = $1`, `lower(email) = $1` | Expression index on that exact expression |
| `title like '%term%'` | Full-text (`tsvector` column, GIN, `@@`), or trigram GIN if the extension is installed |
| Geometry, ranges, nearest-neighbour | `using gist` |
| Append-only time series, hundreds of millions of rows | `using brin (created_at)` |

### 4. Keep RLS policies cheap (critical, if the project uses RLS)

A policy runs for every row the query touches. A function call in it runs per row, unless you wrap it in a sub-select, which Postgres evaluates once.
```sql
-- before: current_setting() called for every row
create policy own on orders using (user_id = current_setting('app.user_id')::bigint);
-- after: evaluated once, and the column is indexed
create policy own on orders using (user_id = (select current_setting('app.user_id')::bigint));
create index orders_user_id_idx on orders (user_id);
```
Index every column a policy compares. Put a membership lookup in a `security definer` function with `set search_path = ''`, in a schema clients can't call, that still checks the caller's id inside, with `execute` revoked from public roles. Never fix slowness by disabling RLS or using a role that bypasses it.

### 5. Pool connections and set timeouts (critical)

Each connection costs about 1-3 MB and a server process. One per request exhausts the server under load.
```ts
// before: a new client per request
const client = new Client(config); await client.connect();
// after: one pool per process, created at startup
const pool = new Pool({ ...config, max: 10 });
```
- Size the server side at about `cores x 2` connections; `instances x max` stays under `max_connections` with room for admin. A bigger pool hides a leak or a long transaction; it doesn't fix it.
- A transaction-mode pooler shares a connection between transactions: named prepared statements, `set` without `local` and session advisory locks break there. Turn off named prepared statements in the driver, or use session mode.
- Set `statement_timeout` (for example 30 s for web requests) and `idle_in_transaction_session_timeout` (for example 30 s).

### 6. Fetch related rows in one query (high)

A query inside a loop over rows is N+1 round trips.
```sql
-- before: once per user
select * from orders where user_id = $1;
-- after: once for all of them (or a join, or the ORM's eager load)
select id, user_id, total from orders where user_id = any($1::bigint[]);
```

### 7. Select only the columns you use (medium)

`select *` drags large `text` and `jsonb` columns over the wire, blocks index-only scans, and sends any column added later.
```sql
-- before
select * from users where email = $1;
-- after
select id, name from users where email = $1;
```

### 8. Paginate with a cursor, not OFFSET (medium)

`offset 100000` reads and discards 100,000 rows. Keyset costs the same on every page. `database-design` covers the tie-break and the cursor format.
```sql
-- before
select id, name from products order by created_at, id limit 20 offset 100000;
-- after: index on (created_at, id); $1, $2 are the last row's values
select id, name, created_at from products
where (created_at, id) > ($1, $2) order by created_at, id limit 20;
```

### 9. Batch writes (medium)

One statement per row is a round trip per row, and select-then-insert races.
```sql
-- before: a loop of these
insert into events (user_id, action) values ($1, $2);
-- after: about 1,000 rows per statement (COPY for bulk loads)
insert into events (user_id, action) select * from unnest($1::bigint[], $2::text[]);
insert into settings (user_id, key, value) values ($1, $2, $3)
  on conflict (user_id, key) do update set value = excluded.value;
```

### 10. Keep transactions short, lock in one order (medium-high)

A transaction holds its row locks and a pooled connection until it ends. No HTTP, email or LLM call inside one. Several rows: lock them in a fixed order, or two transactions deadlock.
```sql
-- before: lock the row, call the payment API for seconds, then update
-- after: call the API first, then one short statement
update orders set status = 'paid', payment_id = $1 where id = $2 and status = 'pending' returning id;
select id from accounts where id = any($1::bigint[]) order by id for update;
```

### 11. Build job queues with SKIP LOCKED (medium-high)

Without it, every worker waits on the row the first one locked.
```sql
-- before
select * from jobs where status = 'pending' order by created_at limit 1 for update;
-- after: each worker claims a different row, in one statement
update jobs set status = 'running', started_at = now()
where id = (select id from jobs where status = 'pending'
            order by created_at limit 1 for update skip locked)
returning id, payload;
create index jobs_pending_idx on jobs (created_at) where status = 'pending';
```
For "one runner at a time" without a lock table: `pg_try_advisory_xact_lock(hashtext('nightly-report'))`.

### 12. Migrate without locking a busy table (medium-high)

A plain `create index` blocks writes until it finishes.
```sql
-- before
create index orders_status_idx on orders (status);
-- after: outside a transaction, failing fast instead of queueing
set lock_timeout = '5s';
create index concurrently orders_status_idx on orders (status);
```
Add constraints `not valid`, then `validate constraint`. The full table is in `database-design`.

### 13. Fresh statistics; partition only huge tables (low-medium)

After a bulk load or big delete, `analyze` the table. High-churn tables can set `autovacuum_vacuum_scale_factor = 0.05` and `autovacuum_analyze_scale_factor = 0.02` (defaults 0.2 and 0.1). Partition by time only past about 100 million rows, or when old data is dropped by date.

## Reading EXPLAIN

Use `explain (analyze, buffers)` only on a local or test database. `analyze` really runs the statement: wrap an `update` or `delete` in `begin` and `rollback`. A plan on a near-empty table proves little; say how many rows there were.

| You see | It usually means |
|---|---|
| `Seq Scan` with a `Filter` on a large table | No usable index (rules 1-3) |
| `Rows Removed by Filter` far above rows returned | The index misses a column, or the filter isn't selective |
| Estimated rows off from actual by 10x or more | Stale statistics: `analyze` |
| `Nested Loop` with a high `loops` count | No index on the inner join column |
| `Sort Method: external merge` | The sort spilled to disk: index the `order by`, or raise `work_mem` |
| `Buffers: read` far above `hit` | Not cached: fewer columns or a smaller index helps |
| `Heap Fetches` on an index scan | A covering index would avoid them |

Given `pg_stat_statements` output, rank by total time (calls x mean), not mean alone.

## If you're building

- Name, in the PR body, the index that serves each new query.
- Add a test that counts queries for any list or loop. Never assert on wall-clock time.
- Run plans and migrations only on the project's local or test database, with its own commands.
- `ask_human` (options, recommendation first), then end your turn, before changing pool sizes or server settings, adding an extension, or partitioning.

## If you're auditing

You read; you never edit or run anything. Axis `performance`.
- `critical`: an N+1 or unindexed lookup on a request path over a growing table; a connection per request; a per-row function in a policy on a large table.
- `required`: an unindexed foreign key; `offset` on a growing list; an outside call inside a transaction; a worker queue without `skip locked`; a blocking `create index` on a live table.
- `optional`: `select *`, a missing covering column, a redundant index.
- Write impact as likely, with its reason ("one query per order: a 500-row page runs 501"). A plan you didn't see is "manual: run `explain` on production-sized data". Old problems get `outsideTask: true`.

## Red flags

- A new `where` column with no index and no plan or table size saying it's fine.
- Raising the pool size to fix timeouts.
- A plan from an empty dev database quoted as proof.

## Done when

- **Builder:** `open_pull_request` with each query and its index in the body, query-count tests in `tested.commands`, and any plan named with its row count.
- **Auditor:** `submit_review` with each finding's rule, likely impact, unverified plans marked manual, and a `doneWell`.
