# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Set up

You need Node.js 22.12+ and Git.

```bash
git clone https://github.com/Eternal128/cubicle.git
cd cubicle
npm install      # installs, builds, and turns on the git hooks
npm run dev      # demo server on :4747 and the UI with hot reload on :5173
```

Open http://localhost:5173 and click the suggested request to watch the demo team.

## Before you open a pull request

```bash
npm run typecheck
npm test
npm run build && npm run build:demo && npm run e2e
```

All must pass. CI runs the same checks on Linux, and the tests on macOS and the oldest Node.js we support. The browser test needs both builds: it runs the app in demo mode and the hosted demo.

It uses your installed Google Chrome. Without Chrome, install Playwright's Chromium once and run it the way CI does:

```bash
npx playwright install chromium
CI=1 npm run e2e
```

## The rules

The full rules are in [`AGENTS.md`](AGENTS.md), for people and AI assistants alike. The short version:

- **Branches** are `feat/<what-it-does>`, in lowercase kebab-case.
- **No AI co-author or "Generated with" lines** in commits or PRs. The git hooks check this.
- **One PR, one idea.** Say what changed, why, and how you tested it.
- **Keep the boundaries:** the core never imports Claude Code, git or HTTP directly; the UI only imports `shared/` (the hosted demo's engine in `web/demo/` also runs the core). See [`docs/plan.md`](docs/plan.md) §4.
- **Add tests** for what you change: pure logic in `test/unit`, tools through a real MCP client, git against a temporary repo, and UI behaviour in the Playwright test.
- **Big design changes** get a short decision record in [`docs/decisions/`](docs/decisions/).

## Releasing

1. Bump `version` in `package.json`, and rename the changelog's `## Unreleased` heading to the version (`## 1.2.3`), with a new empty `## Unreleased` above it.
2. Run `npm run check:desk-walls` with the latest Claude Code. It checks, against the real CLI, that agents' file tools can't leave their folder (about $0.03). `MIN_CLAUDE_CODE` in `src/server/doctor.ts` is the oldest version this check has passed on: raise it if a fix depends on a newer one.
3. Merge to `main`, then tag: `git tag v1.2.3 && git push origin v1.2.3`.
4. The release workflow runs all of CI on the tagged commit, packs the package, installs it in an empty folder and opens the demo (`scripts/smoke-package.mjs`). Then, if the commit is on `main`, it publishes it to npm (with provenance), and publishes a GitHub Release with the package attached and that version's changelog section as the notes.

Publishing uses npm's [trusted publishing](https://docs.npmjs.com/trusted-publishers): no token is stored anywhere. npm trusts this repository's `release.yml` workflow directly, set up once on npmjs.com under **cubicle-ai → Settings → Trusted publisher**: GitHub Actions, user `Eternal128`, repository `cubicle`, workflow `release.yml`, no environment. If that setting is missing or doesn't match, the publish step fails and no GitHub Release is made. Only the publishing jobs in `release.yml` hold publish rights, and they run none of this repo's code: keep it that way when you edit it.
