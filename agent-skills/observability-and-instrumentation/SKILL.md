---
name: observability-and-instrumentation
description: Adds structured logs, metrics and traces with the project's existing logger so a feature's behavior can be diagnosed from its output. Use when you are the backend builder and the task adds I/O, external calls, retries, queues, background jobs or new error paths.
---

# Observability and Instrumentation

> Cubicle's edition of `observability-and-instrumentation` and its checklist from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- The task adds an endpoint, an external call, a database or file write, a retry, a queue consumer, a scheduled or background job, or a new error path.
- A bug report said "we couldn't tell what happened".
- Not for fixing a failure right now (`debugging-and-error-recovery`) or for measured slowness (`performance-optimization`).

## Before you start

1. Find what the project already uses: its logger (search for the logger import or a `logger` module), any metrics or tracing library, how request or correlation ids are made, and its log field names. **Use that.** Don't add a logging, metrics or tracing library the project doesn't have; if one seems needed, say so in the PR body or `ask_human`.
2. If the project has no logger at all, follow whatever it does for errors today and note the gap in the PR body.

## Steps

### 1. Write the on-call questions first

Before adding any telemetry, write 2-4 questions someone will ask when this feature misbehaves. Put them in the PR body. Every signal you add must help answer one. Example for a payment retry:

1. What share of payments succeed first time versus after a retry?
2. When one fails for good, why: provider error, timeout or validation?
3. Is the provider slower than usual?

If you can't name the questions, you will log everything and learn nothing.

### 2. Pick the signal

| Signal | Answers | Example |
|---|---|---|
| Structured log | Why did this one case happen? | `payment_failed` with the provider's error code |
| Metric | How often, how fast, in total? | p99 latency of provider calls |
| Trace | Where did the time go across hops? | One slow checkout split by call |

Metrics say **that** something is wrong, traces say **where**, logs say **why**. Only add metrics or traces if the project already has the library.

### 3. Structured logs

- Log events, not sentences: a stable `event` name plus fields. Example in TS:
  ```ts
  logger.warn({ event: 'payment_failed', paymentId, provider: 'stripe', errorCode: err.code, attempt }, 'payment failed');
  ```
  not a sentence with the values pasted in, like `logger.info('Payment ' + id + ' failed after ' + n + ' retries')`.
- Levels: `error` = something broke and someone may need to act; `warn` = degraded but handled (retry worked, fallback used); `info` = a significant business event; `debug` = diagnostic, off in production.
- **Correlation id on every line.** Accept or create one where the request or job starts, attach it with a child logger or the project's context, and pass it on outbound calls and queue messages.
- **Name the entry point** when one log stream has several callers (a scheduler, a replay endpoint, a CLI run): set an `entryPoint` field where the run starts and pass it on with the correlation id. Don't infer it downstream.
- External calls: log metadata only (endpoint, status, latency, attempt, sanitized ids).

### 4. Never log secrets or PII

No passwords, tokens, API keys, auth headers, cookies, full request or response bodies, or unredacted personal data (emails, names, addresses, card numbers). Allowlist the fields you log; don't spread whole objects into a log call. This also applies to span attributes and metric labels.

### 5. Metrics, if the project has them

- **RED** for each new endpoint and external dependency: Rate, Errors, Duration. **USE** for queues and pools: Utilization, Saturation, Errors. Track queue depth and job duration for workers.
- Duration is a histogram, read as p50/p95/p99. Never an average.
- **Bounded labels only:** route template (`/api/tasks/:id`), status class (`5xx`, not `503`), provider name. Never user ids, emails, tenant ids, request ids, raw URLs or error text as labels: each unique value is a new series. Those belong in logs.

### 6. Traces, if the project has them

Add a span only around a meaningful unit of work (`chargeProvider`, `applyDiscounts`), with the attributes someone would filter by. Carry trace context across every async boundary (HTTP headers, queue metadata) or the trace breaks there.

### 7. Alerts, only if the project keeps them as code and the task asks

Alert on symptoms users feel (error rate, p99 latency, queue age), not causes (CPU, one restart). Each alert must be actionable and have a justified threshold and duration.

### 8. Test the telemetry

Instrumentation is code and can be wrong. You can't see staging or a dashboard, so prove it in tests:

- Inject or capture the logger the way the project's tests do, drive the error path, and assert the event name, level, key fields and correlation id.
- Assert that a secret or personal field passed in does **not** appear in the output.
- If metrics exist, assert the counter or histogram moved with the expected labels.
- Run the project's own test command, for example `npm test`.

## Red flags

- A change with retries, queues or external calls and no new telemetry.
- Log lines built by string interpolation.
- No correlation id: every line an orphan.
- `[object Object]` or a whole error or request object in a log.
- A user id, URL or message text as a metric label.
- Latency as an average.
- A new logging or metrics dependency the project didn't have.
- "I'll add logging after it works": after means after the first incident.
- "More logs is more observability": three queryable events beat three hundred lines of prose.
- "console.log is fine for now": unstructured output can't be filtered or correlated.

## Done when

In `open_pull_request`:

- `body`: the on-call questions and which log event, metric or span answers each; confirmation that no secret or PII is logged and how a test proves it; and that nothing was checked in staging, a log aggregator or a dashboard.
- `criteria`: each acceptance line with evidence (test name or file and line).
- `tested.commands`: the commands you ran, or a `skipReason` if one isn't allowed.
