# Security

Cubicle runs AI agents that can read and change code on your machine. This page explains what protects you, what doesn't, and how to report a problem.

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's private reporting instead: **Security → Report a vulnerability** on [the repository](https://github.com/Eternal128/cubicle/security). I'll reply as soon as I can.

## What Cubicle protects against

| Risk | Protection |
| --- | --- |
| Agents changing your own checkout | Workers write only in their own git worktree under `.cubicle/desks/`: Claude Code refuses their file tools any path outside it, and the sandbox does the same for their commands. The lead has read-only file tools. |
| Agents reading your other files | Every agent's file tools (Read, Grep, Glob) are refused paths outside its own folder (its desk, or the repo for the lead), and inside it `.env` files and `.cubicle/`. With the sandbox on, commands can't read the repo's `.env` files (those there when Cubicle starts) or Cubicle's secrets and run folders either. Key folders like `~/.ssh` and `~/.aws` are refused to file tools and commands alike. `npm run check:desk-walls` checks this against the real Claude Code. |
| Agents running dangerous commands | Each role has a Claude Code tool allow-list. `git push`, `git merge`, `gh pr merge`, `rm -rf` and web access are always denied. Anything not on the list is refused. |
| Code reaching `main` without review | There is no merge tool. Code leaves a worktree only through `open_pull_request`, which checks the branch name and refuses AI co-author lines. |
| Runaway spending | A cap per turn (enforced by Claude Code between model calls) and a total cap per agent. |
| Web pages talking to Cubicle | The server listens on `127.0.0.1` only and rejects requests whose Host isn't local, which blocks DNS rebinding. From a web page, it takes requests only when the page is the office itself: not a site, and not another app on a localhost port. |
| A repo steering `cubicle mcp` elsewhere | The bridge from your Claude Code reads `.cubicle/server.json` to find the office, but doesn't trust it: it refuses any address that isn't `127.0.0.1` or `localhost`, and uses an office only if it answers with the id written for this run and its process is still running. |
| A repo that brings its own `.cubicle/` | Cubicle trusts that folder: its settings can start programs, pass on your shell's secrets and turn the sandbox off. So if git tracks anything in it, or it's a link, `cubicle` and `cubicle mcp` refuse to start before reading it, and say how to remove it. A folder that arrives some other way (a zip, say) isn't noticed: delete a `.cubicle/` you didn't make. |
| Other programs posing as an agent | Each agent's MCP endpoint needs a secret that is new every run. (An agent still in a turn from before a restart keeps its own until the next start.) It's passed to Claude Code in a file only you can read, never on the command line. |
| Secrets in prompts | Cubicle never reads `.env` files into prompts, and agents' file tools can't open them. Agents ask for keys through "Needs you". |
| Your shell's secrets reaching agents | Agents get your shell's environment minus anything that looks secret: names with a `TOKEN`, `KEY`, `SECRET`, `PASSWORD`… part, and URLs with a password in them. Claude Code's own variables (`CLAUDE_*`, `ANTHROPIC_*`) are kept. Cubicle lists what it held back when it starts; you choose what else agents get (`passEnv`, or Settings → Environment). |

## What it doesn't protect against

- **Allowed commands run on your machine.** Workers may run your tests and `npm install`, which can run package install scripts. Use Cubicle on code and dependencies you trust. Docker sandboxing is on the roadmap.
- **Secrets with ordinary names.** The filter goes by names and URL shapes. A secret in a variable called, say, `STRIPE` gets through. Keep secrets in clearly named variables, or out of the shell you start Cubicle from.
- **Prompt injection from the repo.** An agent reads your files; text in them could try to steer it. The allow-list and the review gate limit what it can do, and you review every PR.
- **Local users with your permissions.** Anyone who can act as your user on this machine can already read `.cubicle/` and run commands as you.
- **Other users on the same machine.** They can't read `.cubicle/` (on Windows, file modes don't apply: it gets your folder's permissions). But the office has no login: while it runs, any user or program that can reach `127.0.0.1` can use it, and its desk console runs commands as you. Run Cubicle on a machine only you use.

## Files Cubicle writes

- `.cubicle/` itself is readable only by you (mode 0700), checked and tightened every time Cubicle starts. The terminal says so if it had to tighten anything.
- `.cubicle/config.json` holds your settings, including any environment variables and MCP server headers you gave agents (API keys, tokens). It's readable only by you (mode 0600).

- `.cubicle/secrets.json` holds each agent's tool secret, so a turn that keeps running after Cubicle closes can still use its tools when Cubicle is back. The others' are replaced at each start. It's created readable only by you (mode 0600), and `.cubicle/` is kept out of git.
- `.cubicle/server.json` says where the running office is (its local address, process id and this run's id), so `cubicle mcp` can find it. It's readable only by you (mode 0600) and removed when Cubicle closes.
- `.cubicle/runs/<run>/` holds each turn's output. Its `spec.json` and `mcp.json` (which can include your configured environment variables and the agent's secret) are private files, deleted when the turn has been read to the end. Finished runs are deleted after a day.
