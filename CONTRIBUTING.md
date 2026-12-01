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

All must pass. CI runs the same checks. The browser test needs both builds: it runs the app in demo mode and the hosted demo.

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

1. Bump `version` in `package.json` and add a section to `CHANGELOG.md`.
2. Merge to `main`, then tag: `git tag v1.2.3 && git push origin v1.2.3`.
3. The release workflow tests, packs, smoke-tests the package and publishes a GitHub Release with it.
