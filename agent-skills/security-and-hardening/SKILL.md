---
name: security-and-hardening
description: Threat-models a change and checks it against the OWASP Top 10 and LLM Top 10. For the security auditor (findings via submit_review) and every builder (build it safely). Use when a change touches untrusted input, auth, sessions, personal data, uploads, webhooks, outbound fetches, dependencies or an LLM feature.
---

# Security and Hardening

> Cubicle's edition of `security-and-hardening`, its `hardening-patterns.md`, `references/security-checklist.md` and the `security-auditor` persona from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- You're the security auditor and a high-risk task has reached you.
- You're building something that takes outside data, handles sign-in, stores personal data, calls other services, adds a dependency or calls an LLM.

## Before you start

1. `get_my_task`: read the spec and its `riskReasons`.
2. **Map the trust boundaries**: requests, uploads, webhooks, third-party APIs, queues, config, **LLM output**, and local values another process wrote (a command line, a path in a job payload). Trust follows who *wrote* a value, not which channel delivered it.
3. **Name the assets** (credentials, personal data, payments, admin actions), then run STRIDE over each boundary:

   | Threat | Ask | Usual fix |
   |---|---|---|
   | Spoofing | Can someone pretend to be a user or service? | Authentication, signature checks |
   | Tampering | Can data be changed in transit or at rest? | Parameterised queries, integrity checks, HTTPS |
   | Repudiation | Can an action be denied later? | Audit log of security events |
   | Information disclosure | Can data leak? | Field allowlists, generic errors |
   | Denial of service | Can it be overwhelmed? | Size caps, rate limits, timeouts |
   | Elevation of privilege | Can a user gain rights? | Authorisation checks, least privilege |

## What to check

- **Validate at the edge** with the project's schema validator: shape, lengths, enums, formats. Reject with a clear 4xx; later code uses only the parsed value. Client-side checks are not security.
- **Injection and XSS.** Parameterise every SQL, NoSQL and shell call. Encode output through the framework; no `eval` or `innerHTML` with user data.
- **Access control per resource.** Being signed in is not enough: the user must own, or be allowed on, *this* record. Changing an id in the URL must not show someone else's data (IDOR, A01:2025).
- **Auth and sessions.** Passwords hashed with bcrypt (12+ rounds), scrypt or argon2. Session cookies `httpOnly`, `secure`, `sameSite` lax or strict. Reset tokens single-use and short-lived. Auth endpoints rate-limited (about 10 tries per 15 minutes), in a shared store when several instances run.
- **Keys and tokens you issue.** At least 32 random bytes from the crypto source, shown once, with a short prefix (`rk_`) that secret scanners can spot. Store only a SHA-256 hash (no bcrypt: the key isn't a guessable password, and every request checks it) and look it up by that hash. Rotation keeps the old key working for a stated window, then refuses it, with a test on each side of the cutoff using an injected clock. Never log a key, the `Authorization` header or a full request.
- **Headers and CORS.** Security headers on every response; CSP from `default-src 'self'`. CORS limited to configured origins, never `*` with credentials. No stack traces in error responses.
- **Uploads.** Allowlist types, cap size; the extension proves nothing.
- **SSRF.** A server fetch of a user-influenced URL (webhooks, import from URL, link previews) needs an allowlisted host where one can exist. Webhooks can't have one, so refuse every address that isn't public: loopback, private, link-local (`169.254.169.254`), CGNAT `100.64/10`, multicast, reserved, and in IPv6 allow only `2000::/3` (that blocks `::1`, `fc00::/7`, `fe80::/10` and IPv4-mapped `::ffff:10.0.0.1`). Check the address you connect to, not one you looked up earlier: in Node, pass the request a `lookup` that checks every resolved address, so DNS rebinding can't swap it. `lookup` is skipped for IP literals, so parse with `new URL()` first (it turns `2130706433` into `127.0.0.1`, and `[::ffff:10.0.0.1]` into `[::ffff:a00:1]`, so compare ranges as numbers, not text) and check those too. Check on every send, not only at registration; turn redirects off; refuse other schemes and URLs with a username or password; and never put the resolved IP in an error the caller sees.
- **Destructive operations on derived paths.** Before a delete, move or overwrite whose target came from a payload, config or another process, require all three: the path, with symlinks resolved, is under an allowlisted root; it is at least one level below that root; and it has ownership evidence read before the operation. On refusal, log and stop; never fall back to a broader path.
- **Secrets.** From the environment only; `.env` and key files gitignored. Nothing secret in code, logs, error bodies, prompts or fixtures.
- **Supply chain**, judged by reading package files, not running audits: one committed lockfile that changes with the manifest; new `preinstall`/`install`/`postinstall` scripts; typosquats (`crossenv` for `cross-env`); a dependency the project already covers; git or URL dependencies.
- **LLM features.** Model output is untrusted: never into `eval`, SQL, a shell, HTML or a path; validate against a schema, then encode (LLM05). Enforce permissions in code, not the system prompt (LLM01). Keep secrets, other tenants' data and the system prompt out of the context (LLM02, LLM07). Scope tools, confirm destructive actions (LLM06), cap tokens and loops (LLM10).
- **Personal data.** Only for a stated purpose, kept out of logs, with a retention limit and a working delete path.

Baseline: OWASP Top 10:2025 and the OWASP Top 10 for LLM Applications.

## If you're auditing

You read; you never edit or run anything.
- Follow untrusted data from where it enters through the diff. Report real exploits, not theory.
- Map severity: Critical to `critical`, High to `required`, Medium to `optional`, Low or Info to `nit`. Use axis `security`.
- Every `critical` and `required` finding gets an exploit scenario in the `issue` ("A signed-in user requests `/api/invoices/124` and reads another customer's invoice") and an exact `fix`. Never suggest turning a control off as the fix.
- Found a real secret in the diff or the code? Make it `critical`, and say in the `fix` that the human must revoke and rotate it first. Never suggest rewriting history as the fix.
- Problems already there get `outsideTask: true`. Non-security issues go in as `optional`.

## If you're building

- Work through "What to check" as you write. Add an abuse-case test per boundary: the wrong user, the oversized body, the private-IP URL.
- **Ask first** with `ask_human` (2-4 options, recommendation first), then end your turn, unless the task already asks for it: a new auth flow or change to auth logic, a new kind of sensitive data, a new external service, CORS changes, an upload handler, rate-limit changes, elevated roles, a new dependency.
- Found a committed secret? Never rewrite history. Remove it from the code and tell the human in the PR body to rotate it.
- Security issues you saw but didn't touch go under "Noticed but not touching" in the PR body.

## Red flags

- User input reaching a query, shell, HTML or path unchanged; `fetch(userUrl)` with no allowlist.
- A protected endpoint that checks sign-in but not ownership.
- A delete whose path came from a payload, guarded only by a shape check.
- CORS `*`, tokens in `localStorage`, a lockfile change with no manifest change.
- "It's internal, security doesn't matter." Internal tools get compromised.
- "The framework handles it." Only if you use it correctly.
- "It's just model output." It can be SQL, a script tag or a shell command.

## Done when

- **Auditor:** `submit_review` with exploit scenarios and fixes on every `critical` and `required`, what you couldn't check in the summary, and at least one `doneWell`.
- **Builder:** `open_pull_request` with the abuse-case test commands in `tested.commands`, criteria evidence, and any secret the human must rotate named in the body.
