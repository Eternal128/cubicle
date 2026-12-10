---
name: release-readiness
description: Makes a change safe to ship before it leaves the worktree: a kill switch for risky behaviour with both states tested, config read and checked once at startup, a health check, errors that tell operators what broke, and ship notes in the pull request (env vars, migrations, flag, rollback, what to watch). For the backend and devops builders. Use when a change alters behaviour users rely on, adds config or an env var, adds a migration or a job, or changes build, deploy or start-up.
---

# Release Readiness

> Cubicle's edition of `shipping-and-launch` from addyosmani/agent-skills (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

You don't deploy; the human does, after merging. Your job is to hand them a change that can be turned on, watched and turned off without drama. The test of a ship-ready pull request: someone who didn't write it can release it and roll it back from the PR body alone.

## When to use

- The change alters behaviour existing users rely on, or is risky to get wrong in production (payments, auth, data writes, a new dependency in the request path).
- It adds an env var, config key, migration, background job, cron, queue or external call.
- It changes the build, the start command, the Docker image, the CI deploy steps or the runtime version.

## 1. A kill switch for risky behaviour

If turning the change off would otherwise need a revert and redeploy, put it behind a flag:

- Use the project's flag mechanism if it has one. If not, an env var read once in config is enough: `FEATURE_TASK_SHARING=on`. Don't add a flag service.
- **Default off** for new behaviour that changes what users see or what data is written; default on only for fixes.
- The old path keeps working while the flag is off. Both states are tested: one test with the flag on, one with it off.
- One flag per feature, never nested. Name the owner and the clean-up in the PR body: "Remove the flag and the old path once it is on everywhere."

Not everything needs a flag. A new endpoint nobody calls yet, a pure refactor, a bug fix or a docs change ships plain.

## 2. Config: read once, check at startup

- Every new setting is read in one place (the project's config module), parsed and validated there, with a type. Never `process.env.X` scattered through the code.
- Missing required config fails at startup with a sentence that names the variable and what it's for: `SMTP_URL is not set. It is needed to send sign-in emails.` Not at the first request, at 3 a.m.
- Optional config has a safe default, written in the code and in the example env file (`.env.example`, never `.env`).
- Secrets come from the environment only. Never log them, never put them in errors, never commit them.

## 3. Operable from the outside

- **Health check.** If the service has one, make sure the change keeps it honest: a new hard dependency (a database, a queue) is checked by readiness, not by liveness. If it has none and the task adds a server, add a cheap `GET /health` returning 200.
- **Errors operators can act on.** Log the failing operation, the id it was working on and the cause, once, at the boundary. The user gets a safe message; the log gets the detail. `observability-and-instrumentation` has the rules.
- **Graceful stop.** A new server, worker or job stops on SIGTERM: stop taking work, finish or hand back what's in flight, close connections, exit. `backend-reliability` covers jobs that can run twice.
- **Timeouts** on every new outbound call. A hung dependency must not hang the release.

## 4. Build and start-up changes (devops)

- Pin what you change: the runtime in `.nvmrc` or `engines`, image tags by version, actions by version or commit.
- The production build runs without dev-only tools, and the start command uses the built output.
- A changed build must still run the same quality gates in CI (`ci-cd-and-automation`).
- Run the build and the start command locally where the sandbox allows; if it can't run here, say so and why.

## 5. The checks before you open the pull request

Run the project's own commands, as `verification-before-done` says:

- tests, type-check, lint and build all pass;
- no `console.log` or debug output left in production code, no commented-out code, no TODO the task should have resolved;
- new inputs are validated at the edge (`security-and-hardening`);
- a migration runs up, down and up again against a local or test database (`database-design`).

## 6. Ship notes in the pull request body

Add a short section only when something needs the person releasing it to act or watch:

```
Ship notes
- Env: SMTP_URL (required, from the mail provider). FEATURE_TASK_SHARING (optional, default off).
- Migration: 0042_add_shares.sql, additive, reversible, no lock beyond a moment.
- Order: run the migration, deploy, then turn the flag on for the team first.
- Watch: errors on POST /api/tasks/:id/share, and p95 latency of GET /api/tasks.
- Roll back: set FEATURE_TASK_SHARING=off. The migration can stay; the old code ignores the table.
```

The rollback line must be true: if the change can't be rolled back by a flag or a revert (data already rewritten, a contract step), say exactly what can't be undone. If nothing needs action, write "Ship notes: none, plain deploy."

## Red flags

- A risky behaviour change with no way to turn it off but a revert.
- A flag with only the "on" path tested.
- `process.env` read deep inside the code, or a missing variable that fails at first use.
- A new env var not in the example env file or the PR body.
- A rollback line that assumes a migration can be undone when it can't.
- A deploy or start-up change that was never run, reported as working.

## Done when

- Risky behaviour sits behind a flag, default off, with both states tested.
- New config is read once, validated at startup, documented in the example env file.
- New servers and jobs have timeouts, a health check that tells the truth and a graceful stop.
- The PR body has ship notes (or says none are needed), with a rollback that is true.
