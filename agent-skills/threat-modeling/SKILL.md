---
name: threat-modeling
description: Runs a short STRIDE pass over one change: a text data-flow diagram, trust boundaries, threats per element, a 4x4 risk score, and a mitigation plus a test for each threat. For the lead (threats become acceptance criteria), the backend builder (build and test the mitigations) and the security auditor (check them in the diff and grade them, read-only). Use when a task touches sign-in, access rules, money, file uploads or downloads, webhooks, or personal data.
---

# Threat Modeling

> Cubicle's edition of `stride-analysis-patterns`, `attack-tree-construction`, `threat-mitigation-mapping`, `security-requirement-extraction` and the `threat-modeling-expert` and `backend-security-coder` agents from wshobson/agents (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

`security-and-hardening` is the checklist of controls (OWASP, headers, SSRF, secrets). This skill is the method that finds which threats this change has, so the right controls get built and tested.

## When to use

- **Lead:** planning a task with `riskReasons` `auth`, `payments`, `data` or `security`, or one that handles uploaded files.
- **Builder:** your task has one of those reasons.
- **Security auditor:** such a task reached you.

## Before you start

1. `get_my_task` (the lead starts from its own plan). Read the routes, middleware, models and jobs the change touches, not only the spec.
2. Name the **assets**: credentials and sessions, money and balances, personal data, files, admin actions. A change that touches none of them needs only a light pass.

## The pass

Do it in your reasoning. The result goes into the task, the PR body or the review, never into a file.

### 1. Draw the data flow in text

Four kinds of element: **external entity** `[ ]` (a user, a provider), **process** `( )` (a handler, a job), **data store** `[( )]` (a table, a bucket, a cache), **data flow** `-->` (what moves, with its fields).

```
[Browser] --POST /api/invoices/:id/pay {cardToken}--> (pay handler)
(pay handler) --SELECT invoice WHERE id--> [(invoices)]
(pay handler) --charge(amount, token, key)--> [Payment provider]
[Payment provider] --webhook payment.succeeded--> (webhook handler)
(webhook handler) --UPDATE invoices SET paid--> [(invoices)]
```

### 2. Mark the trust boundaries

A boundary sits wherever data moves between parties trusted differently: internet to server, server to provider, provider to webhook, one tenant's rows to another's, a job payload, an uploaded file, LLM output. List them: "TB1 browser to pay handler; TB2 provider to webhook handler". Every flow that crosses one is in scope.

### 3. List threats per element

Only some letters apply to each kind of element:

| Element | S | T | R | I | D | E |
|---|---|---|---|---|---|---|
| External entity | yes | | yes | | | |
| Process | yes | yes | yes | yes | yes | yes |
| Data store | | yes | yes | yes | yes | |
| Data flow | | yes | | yes | yes | |

For each element and letter that applies, write the threat as **who does what and gets what**: "A signed-in user puts another customer's invoice id in the URL and pays or reads it." Not "IDOR". Skip a letter only with a reason.

### 4. Rate each threat

Score = impact x likelihood, each 1 to 4.

| | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| Impact | Cosmetic | Internal detail leaks, one feature degraded | One user's data or money | Money moved, many users' data, account takeover |
| Likelihood | Needs insider access or another bug first | Needs a rare condition or secret knowledge | Any signed-in user, with a browser and a script | Anyone, no account |

Level: **12 to 16 Critical, 6 to 11 High, 3 to 5 Medium, 1 to 2 Low.** Never rate down because "nobody would think of it".

For each Critical threat, sketch an **attack tree**: the attacker's goal at the root, OR children (any one works) and AND children (all needed). Block the cheapest path first; one blocked child breaks an AND node.

### 5. Map each threat to a mitigation and a test

| ID | Threat | Score | Mitigation (where) | Test |
|---|---|---|---|---|
| E1 | Another user's invoice id pays or reads it | 12 | Query scoped by owner in `invoices` repo | `pay returns 404 for another user's invoice` |

- Prefer a control that **prevents** (an owner check). Add one that **detects** (an audit row) for repudiation and money.
- "Validate input" isn't a mitigation; "`amount` is computed on the server from the invoice" is.
- A mitigation without a test is a hope. A threat left open is a **residual risk**, named and accepted by the human.

## Threats these areas always have

| Area | Threat | Mitigation | Test |
|---|---|---|---|
| Sign-in | Login or reset says whether the account exists | Same body and status for unknown users | Both responses equal |
| Sign-in | Old session works after logout or password change | Revoke sessions server-side | Old token gets 401 |
| Sign-in | Another site posts a form with the user's cookie (CSRF) | `SameSite=Lax` cookies plus a CSRF token or `Origin` check on state-changing routes | Cross-origin POST gets 403 |
| Tokens | Forged or expired JWT accepted | Fixed algorithm list, check `exp` and `aud` | Tampered and expired tokens get 401 |
| Money | Client sends the price | Price from the server's own records | Posted amount is ignored |
| Money | Retry or double click charges twice | Idempotency key (`api-and-interface-design`) | Same key twice, one charge |
| Money | Forged webhook marks an order paid | Verify the signature on the raw body, constant-time compare, refuse timestamps over 5 minutes old | Unsigned and stale webhooks get 400 |
| Money | Two withdrawals race past the balance | Conditional update (`database-design`) | Two concurrent calls, one succeeds |
| Files | `../` in a filename | Storage name made by the server | Traversal name lands under a random key |
| Files | HTML or SVG upload runs script | Type allowlist by content, served as `attachment` with `nosniff` | `.svg` gets a download header |
| Files | Huge upload fills the disk | Size cap before reading the body | Over-cap upload gets 413 |
| User data | Id in URL reads another user's row | `WHERE id = $1 AND owner_id = $2` | Other user's id gets 404 |
| User data | Body sets `role` or `ownerId` | Strict schema with allowed fields only | Extra fields rejected or ignored |
| User data | Response includes hidden fields | Explicit response type | No `passwordHash` in the body |
| Admin | Admin action can be denied later | Append-only audit row: who, what, when, target | Action writes one audit row |

## If you're the lead

You can't edit; the task is your lever.

1. Run the pass on the planned change, from reading the code.
2. Each **Critical or High** threat becomes an acceptance line, phrased as an outcome a test can check, under 200 characters: "A user who sends another user's invoice id to `POST /api/invoices/:id/pay` gets 404 and nothing is charged."
3. **Medium** threats go in `edgeCases`. Low ones you may drop.
4. `risk: high` with every `riskReasons` that applies. Put the existing auth or ownership helper in `files` so the builder reuses it.
5. More than 10 acceptance lines? Split the task.
6. A threat with no clear fix, or a trade-off the human owns (lockout or rate limit, keep or delete data), goes to `ask_human` with options, recommendation first. Then end your turn.

## If you're building

1. Redo the pass on the code you actually wrote. It often adds a flow the plan missed.
2. Write each mitigation's test first and see it fail, then build the mitigation, in the same PR as the feature.
3. PR body: the data-flow text, the boundaries, and the table (ID, threat, score, mitigation, test) for Medium and above, plus residual risks.
4. A High or Critical threat you can't mitigate inside the task: `ask_human` and end your turn. Never drop it quietly.

## If you're auditing

You read; you never edit or run anything.

1. Draw the data flow from the diff yourself before reading the builder's table. A flow or boundary missing from their table is the first place to look.
2. For each flow that crosses a boundary, and each letter that applies: is it mitigated in code (file and line) and tested (test name)?
3. Grade with the score: Critical to `critical`, High to `required`, Medium to `optional`, Low to `nit`. Axis `security`. A mitigation that's claimed but has no test is `required`.
4. Each `critical` and `required` finding gets the exploit as a scenario and an exact `fix`, as `security-and-hardening` asks.
5. In the summary, list the boundaries you checked and what code can't show: deployed config, proxy headers, provider dashboard settings.

## Red flags

- Every threat rated Low.
- "It's behind sign-in." Being signed in says who you are, not what you may touch.
- A webhook handler with no signature check.
- A model drawn from the spec alone, not the code.
- A mitigation named with no test.

## Done when

- **Lead:** each Critical and High threat is an acceptance line, Medium ones are edge cases, and `risk` and `riskReasons` are set.
- **Builder:** `open_pull_request` with the threat table and its tests in `tested.commands`, and residual risks named.
- **Auditor:** `submit_review` with every crossing flow checked, findings graded by score with scenario and fix, unverifiable items in the summary, and a `doneWell`.
