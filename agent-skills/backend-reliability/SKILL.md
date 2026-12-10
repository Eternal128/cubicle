---
name: backend-reliability
description: Makes backend code survive bad input, slow or failing dependencies, duplicate deliveries and restarts: checks at every layer, an error taxonomy, timeouts, safe retries with backoff and jitter, idempotent writes, the outbox, jobs that can run twice, graceful shutdown, rate limits, and a test for each failure path with a fake clock. For the backend builder and, read-only, the code reviewer. Use when a change calls a database, an outside service or a queue, writes data, or adds a background job.
---

# Backend Reliability

> Cubicle's edition of `architecture-patterns`, `saga-orchestration`, `workflow-orchestration-patterns`, `microservices-patterns` and `nodejs-backend-patterns` from wshobson/agents (MIT), and `defense-in-depth.md` from obra/superpowers (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

`api-and-interface-design` covers the inbound idempotency key and error body. `database-design` covers isolation and locks. `observability-and-instrumentation` covers logging retries. This skill covers what happens when things fail.

## When to use

A change calls a database, an HTTP API, a queue, a cache, an LLM or the file system; writes data a retry could repeat; or adds a job, a consumer or a scheduled task.

## Before you start

1. `get_my_task`. List every outside call and every write the change makes. Each gets a timeout, a retry decision and a failure test.
2. Find what the project already has: its HTTP client and timeout setting, a retry helper, error classes, a job queue, how tests fake time. Reuse them. A new resilience library needs `ask_human` first.

## 1. Check at every layer a value crosses

One check at the edge gets bypassed: by a job, a script, another caller, a mock. For a value that can do damage (a path, an amount, an id that picks what to delete):

1. **Entry:** parse it with the project's schema validator where it arrives.
2. **Business logic:** the function that relies on an invariant checks it (`amount > 0`, `from !== to`). Types prove shape, not invariants.
3. **Environment guard:** refuse the dangerous act in the wrong context: a delete outside its root folder, a seed script against production, a test writing outside its temp folder.
4. **Debug capture:** just before the dangerous act, log the inputs and the caller.

Test each layer by skipping the one before it: call the inner function directly with the bad value.

## 2. Error taxonomy

| Kind | Example | Caller sees | Log | Retry |
|---|---|---|---|---|
| Invalid input | Missing field | 400 or 422 with the field | No | No |
| Domain refusal | Not found, not allowed, already done | 404, 403, 409 | info | No |
| Transient dependency | Timeout, reset, 429, 502, 503, 504 | 503 with `Retry-After`, or a retry inside | warn | If safe |
| Permanent dependency | Provider says 400, bad key, card declined | 502, or a domain error ("Card declined") | error | No |
| Bug | Broken invariant, `TypeError` | 500 with a request id, no detail | error, with stack | No |

- Expected failures are typed errors or result values the caller must handle. Bugs throw.
- Classify at the adapter: wrap a provider's error in your own type, keeping `cause`.
- Node's `fetch` rejects every network failure as `TypeError: fetch failed`. The reason (`ECONNREFUSED`, `ENOTFOUND`, `UND_ERR_CONNECT_TIMEOUT`) is in `err.cause.code`: record that, or every failure reads the same.
- Catch only what you can handle. Log once, where it's handled, not at every layer it passes.
- A process with an unhandled rejection or uncaught exception logs and exits 1. Its state is unknown; the supervisor restarts it.

## 3. A timeout on every outside call

- Many defaults wait minutes or forever. Node's `fetch` has no overall timeout: pass `signal: AbortSignal.timeout(5000)`, or use the project's equivalent.
- Starting points from the source: connect 2 s, request 5 s for an internal API, pool acquire 2 s. Raise one only with a reason (a slow report API, an LLM call), never remove it.
- Set a database statement timeout too.
- An inbound request has one deadline, shorter than its caller's. Every call and retry inside must fit in what's left.
- A timeout on a write means "unknown", not "failed". Retry it only with an idempotency key.

## 4. Retries only when safe

Retry when **both** hold: the error is transient (network error, timeout, 408, 429, 500, 502, 503, 504), **and** the operation is safe to repeat (a read, a naturally idempotent write, or a write carrying an idempotency key). Never retry other 4xx, validation errors, auth failures or bugs.

**Outbound webhooks are the exception.** Delivering to an endpoint someone else runs, retry any non-2xx and any timeout: their 404 or 401 is often a deploy in progress. Stripe retries for up to 3 days. Bound it the same way: backoff with jitter over a fixed window, then mark the endpoint failing, stop sending to it and tell its owner, keeping what's undelivered so it can be resent. Don't follow redirects, and send each shop's backlog a few at a time, not all at once after an outage.

- **At most 3 attempts**, and a total time budget (the source stops at 60 s).
- **Exponential backoff with full jitter and a cap.** Honour `Retry-After` when present.
  ```ts
  // attempt starts at 0; random and sleep are injected so tests control them
  export function backoffMs(attempt: number, random: () => number, baseMs = 200, capMs = 10_000): number {
    return Math.floor(random() * Math.min(capMs, baseMs * 2 ** attempt));
  }
  ```
- **Retry at one layer only.** Three layers retrying three times each turn one failure into 27 calls.
- A **circuit breaker** (the source: open after 5 failures, try again after 30 s, close after 2 successes) only if the project has one or the task asks.

## 5. Idempotent writes

- Prefer writes that are naturally safe to repeat: `UPDATE orders SET status = 'paid' WHERE id = $1 AND status = 'pending'`, an upsert on a business key.
- Inbound keys: follow `api-and-interface-design`. Store the key, a hash of the request and the response in the same transaction as the effect.
- Outbound: send providers that accept one (payments, email) a key from your own id, like `charge:<orderId>`. A retry after a timeout then can't charge twice.

## 6. Transactions and the outbox

Saving then publishing loses the event if the process dies in between; publishing then saving announces something that never happened.

- **Outbox:** in the same transaction as the state change, insert into `outbox (id, topic, payload, created_at, sent_at)`. A relay claims unsent rows in batches (`FOR UPDATE SKIP LOCKED`), publishes, sets `sent_at`.
- That is at-least-once delivery, so consumers dedupe on the event id (a unique `processed_events.event_id`).
- Across services, a **saga**: each step has a compensation, run in reverse order; a compensation treats "already undone" as success. Each step gets its own timeout, not one global one.

## 7. Jobs that can run twice

Every job will one day run twice, or twice at once.

- The payload carries ids, not copies of data. Reload, then check it still needs doing (`status = 'pending'`).
- Claim with a conditional update or `FOR UPDATE SKIP LOCKED`. A lease or visibility timeout is longer than the job's own timeout.
- Side effects use idempotency keys built from the job id.
- Bounded attempts (for example 5), then a dead-letter record with the last error. Never retry forever: if the spec says to, ask what happens to a destination that is gone for good.
- A long job saves progress so a rerun resumes.
- A schedule processes "everything due up to now", never "the last minute", so a missed or doubled tick is harmless.

## 8. Graceful shutdown

On `SIGTERM`:

1. Stop taking work: close the listener, stop polling the queue, fail the readiness check.
2. Let in-flight requests and jobs finish, up to a deadline below the platform's kill grace (Kubernetes gives 30 s by default; use about 25 s).
3. Close pools and clients, then exit 0. Past the deadline, exit 1; unfinished jobs return to the queue when their lease runs out.

Liveness checks the process only. A database blip must not restart every instance.

## 9. Rate limits and bounds

- Limit inbound requests per caller (user or API key; IP only for anonymous callers), in a store shared by all instances. The source's general default is 100 requests per 15 minutes; auth limits are in `security-and-hardening`. Answer 429 with `Retry-After`.
- Bound everything: body size, page size, concurrency to each dependency, queue length. Return 503 rather than queue without limit.

## 10. Test each failure path

Cubicle's tests never sleep on wall-clock time. Inject the clock, the sleep and the random source, or use the project's fake timers.

- Fake each dependency at its port, scriptable: fail N times then succeed, never answer, answer 429 with `Retry-After`, answer 400.
- Cases: the timeout fires (fake never answers, advance the clock); retries stop at the cap; a call that gets a 400 is made once; backoff delays match with `random` fixed; the same idempotency key twice gives one effect; a job run twice gives one effect; the relay sends an outbox row written before a "crash"; shutdown drains in-flight work, then closes.
- Assert call counts on the fakes, not log text.

## If you're building

- PR body: a table of each outside call with its timeout, retry rule and idempotency, and each job with how it survives running twice.
- `ask_human` (options, recommendation first), then end your turn, before adding a queue, a resilience dependency or new infrastructure.

## If you're reviewing (read-only)

You read; you never edit or run anything. Axis `correctness`.

- `critical`: a retried write with no idempotency (double charge, double email); a job whose rerun repeats a side effect; a swallowed error on a money or data path.
- `required`: an outside call with no timeout; a retry of a non-idempotent call or of 4xx errors; no backoff, no jitter or no cap; retries at two layers; DB write plus publish with no outbox; a catch-all that continues; no failure-path test; a test that sleeps.
- `optional`: limits not shared across instances; liveness checking dependencies.
- Each finding names the failure ("the provider times out after charging; the retry charges again"). Old problems get `outsideTask: true`.

## Red flags

- "It's an internal service, it won't fail."
- `catch (e) {}`, or a `catch` that logs and carries on.
- `while (true)` around a call.
- A retry count with no delay between attempts.
- "The queue delivers exactly once." None does.

## Done when

- **Builder:** `open_pull_request` with the failure-path tests in `tested.commands` and the outside-call table in the body.
- **Reviewer:** `submit_review` with each finding's failure scenario and fix, what wasn't verified in the summary, and a `doneWell`.
