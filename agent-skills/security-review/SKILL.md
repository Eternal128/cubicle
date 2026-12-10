---
name: security-review
description: Gives a method for security-reviewing a diff without false positives: trace attacker-controlled input to a dangerous sink before flagging, check the controls in between and whether an attacker can reach it, rate confidence, report only high-confidence findings as blocking, skip a fixed list of non-issues, and write every finding in one format. For the security auditor. Use when a task reaches you for a security audit and you need to decide what is really exploitable.
---

# Security Review

> Cubicle's edition of `security-review` (its SKILL.md and SPEC.md) from getsentry/skills (Apache-2.0). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

`security-and-hardening` is the checklist: what a safe change looks like. This skill is how to review a diff against it and report only what an attacker can really use. A short, accurate review is the goal. A long list of pattern matches is a failure: it buries the real hole and trains the team to ignore you.

## When to use

A task has reached you as the security auditor. You can read files and call `get_my_task` and `submit_review`. You can't edit or run anything.

## Before you start

1. `get_my_task`: the spec, its `riskReasons`, and the diff. If the diff was cut, read every changed file.
2. **Scope.** You report on the diff. You research the whole repo to decide whether a finding is real: where values come from, the middleware, the config, the framework's defaults.
3. Name the stack (language, framework, ORM, template engine). What the framework escapes or parameterises for you decides half the findings.

## The method

1. **List the sinks in the diff.** A sink is where data becomes power: a query, a shell call, HTML output, a file path, an outbound URL, a redirect, a deserializer, `eval`, an access decision, a write to another user's record, a prompt to an LLM that has tools.
2. **Trace each sink back to its source.** Follow the value up through assignments, function arguments and callers until you reach where it was written. Trust follows who wrote the value, not which channel carried it.

   | Attacker-controlled: investigate | Server-controlled: usually safe |
   |---|---|
   | Query string, body, path segments, most headers | Environment variables, deployment config |
   | Unsigned cookies, form fields, uploaded files and their names | Constants and values hard-coded in the code |
   | WebSocket and queue messages from clients | Config files the operator writes |
   | Rows another user wrote (names, bios, comments) | Rows only admins or the system write |
   | Webhook payloads before their signature is checked | Signed session data, after the check |
   | LLM output, and documents the LLM read | Framework settings |

3. **Check the controls between source and sink.** Schema validation, an allowlist, parameterised queries, the framework's auto-escaping, a sanitiser, an ownership check, a signature check. A control counts only if it covers this path and this kind of attack: HTML escaping doesn't stop SQL injection, and a length check doesn't stop path traversal.
4. **Check reachability.** Which route or job reaches this code, and who can call it? An unauthenticated route is worst. Any signed-in user is still an attacker for access-control bugs. A path only an operator can reach: note the requirement and don't flag it, unless it lets them exceed their own rights or reach another tenant.
5. **Rate confidence.**

   | Confidence | Means | Do |
   |---|---|---|
   | High | Vulnerable sink, attacker-controlled source confirmed, no effective control | Report at its severity |
   | Medium | Vulnerable sink, but the source or a control is unclear | Report as `optional`, the issue starting "Needs verification:", with the exact question |
   | Low | Theory, best practice, defence in depth | Don't report |

6. **Write it up** in the format below. If nothing is high confidence, the summary says "No high-confidence vulnerabilities found" and names what you couldn't trace.

## Do not flag

- Test files, fixtures, dead code, commented-out code and docs, unless the task is about them.
- Values from environment variables, config, constants or the framework's settings. A fetch to a URL built from config is not SSRF.
- Output the framework escapes by default (JSX text, Vue and Django template variables), unless the code opts out: `dangerouslySetInnerHTML`, `v-html`, a `safe` filter, autoescape turned off.
- Queries through an ORM's normal methods or with bound parameters. Flag only raw SQL built by string concatenation or interpolation.
- Fast hashes (MD5, SHA-1) for checksums, cache keys or ETags. Flag them for passwords and signatures.
- SHA-256 of a random key of 128 bits or more (API keys, session and reset tokens). Slow hashes are for passwords people choose; a key from `crypto.randomBytes` can't be guessed, so a fast hash is right and lets every request check it.
- Non-crypto randomness for UI, sampling or jitter. Flag it for tokens, ids that must not be guessed, and reset codes.
- Missing headers or verbose errors with no shown exploit. Those are `nit` at most, and only if the task touches them.
- A problem someone already guards against elsewhere on the path. Find the guard before you flag.

## Classes, and what makes each real

| Class | Flag when | Not a finding when |
|---|---|---|
| SQL or NoSQL injection | Attacker input is concatenated or interpolated into query text, or a client object becomes a NoSQL filter with operators | It is a bound parameter, or validated to a number or an enum first |
| Command injection | Attacker input reaches a shell string, or becomes an argument that starts with `-` | Arguments go as an array with no shell, from a fixed set |
| XSS | Attacker input reaches raw HTML, an inline script, an `href` that may be `javascript:`, or a DOM `innerHTML` | The template escapes it, or it goes through a sanitiser configured for HTML |
| Access control (IDOR) | A handler loads a record by an id from the request and never checks the caller owns or may see it | The query is scoped to the caller (`where owner_id = caller`) or a policy checks it |
| Authentication | A new route or action skips the sign-in middleware the others use; a token or session is accepted unverified | The route is meant to be public and returns nothing private |
| CSRF | A cookie-authenticated, state-changing request has no token, and cookies are not `SameSite` lax or strict | Auth is a bearer header, or the framework's CSRF protection covers the route |
| SSRF | The server fetches a URL or host the attacker chose, with no host allowlist | The host comes from config, and only the path is user input after encoding |
| Path traversal | Attacker input forms a file path and `..` or an absolute path is not refused after resolving | The name is mapped through an id or an allowlist |
| Open redirect | A redirect target comes from the request with no check that it's a local path | It's a fixed route or an allowlisted host |
| Unsafe deserialisation, eval | Attacker data reaches `eval`, `new Function`, a YAML or pickle loader that builds objects, or a template compiled from input | It is parsed as JSON into a validated shape |
| Mass assignment, prototype pollution | The whole request body is spread into a database update or deep-merged into an object | Fields are picked by an allowlist or a strict schema |
| Secrets | A real key, token, password or private key appears in the diff | It's an obvious placeholder or a test-only fake |
| Race on a limit or balance | A check and a write are separate steps on money, stock, quotas or one-time codes | One atomic statement or a row lock does both |
| LLM injection | Text the model read can make it call a tool with side effects, or its output reaches a sink unchecked | Tools are read-only or confirmed, output is schema-checked before use |

## Severity and format

| Severity | Impact | Maps to |
|---|---|---|
| Critical | Exploitable without sign-in, severe: code execution, injection that reads data, auth bypass, a committed live secret | `critical` |
| High | Exploitable with conditions, significant: stored XSS, SSRF to internal addresses, IDOR on private data | `required` |
| Medium | Needs specific conditions: reflected XSS, CSRF on a state change, path traversal inside a sandboxed folder | `optional` |
| Low | Defence in depth: a missing header, a weak algorithm off the critical path | `nit` |

Every finding uses axis `security`, the `file` and `line` of the sink, and this shape:
- `issue`: "[Class] `<source>` at `<file:line>` reaches `<sink>` at `<file:line>` with no `<control>`. An attacker can `<concrete action and result>`." For example: "[IDOR] `params.id` at `routes/invoices.ts:12` reaches `db.invoice.find` at line 15 with no owner check. Any signed-in user can read another customer's invoice by changing the id."
- `fix`: the exact control and where it goes ("Scope the query: `where: { id, accountId: session.accountId }`"). Never "turn it off" or "add validation" alone.

## If you're auditing

You read; you never edit or run anything.
- Only high-confidence findings are `critical` or `required`. "Needs verification" items are `optional` and never block.
- A real secret is `critical`; the `fix` says the human must revoke and rotate it first. Never suggest rewriting history.
- Problems the diff didn't introduce keep their severity, with `outsideTask: true`.
- Rate by what an attacker can reach, not by what the response shows: blind SSRF to internal addresses is still High. If a finding needs another gap to exploit (no access control on the route), report that gap too, at its own severity; don't lower this one because of it. The change made it worse (now retried, now stored): that's still `outsideTask`, with the change named in the issue.
- Name in the summary what you couldn't trace (a value from another service, runtime config you can't see).

## Red flags

- A finding from a pattern match with no traced source.
- Flagging config, env or constant values as attacker input.
- Flagging auto-escaped output or ORM queries.
- "Could be exploited if..." with no path to the "if".
- A Medium-confidence item marked `required`.
- Ten nits around one real hole. Lead with the hole.

## Done when

- Every sink in the diff was traced to its source, and its controls and reachability checked.
- Every blocking finding is high confidence, in the format above, with an exact fix.
- `submit_review` has the stack and what you couldn't trace in the summary, and at least one `doneWell`.
