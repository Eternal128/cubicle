# Security

Cubicle runs AI agents that can read and change code on your machine. This page explains what protects you, what doesn't, and how to report a problem.

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's private reporting instead: **Security → Report a vulnerability** on [the repository](https://github.com/Eternal128/cubicle/security). I'll reply as soon as I can.

## What Cubicle protects against

| Risk | Protection |
| --- | --- |
| Agents changing your own checkout | Workers write only in their own git worktree under `.cubicle/desks/`. The lead has read-only file tools. |
| Agents running dangerous commands | Each role has a Claude Code tool allow-list. `git push`, `git merge`, `gh pr merge`, `rm -rf` and web access are always denied. Anything not on the list is refused. |
| Code reaching `main` without review | There is no merge tool. Code leaves a worktree only through `open_pull_request`, which checks the branch name and refuses AI co-author lines. |
| Runaway spending | A cap per turn (enforced by Claude Code between model calls) and a total cap per agent. |
| Web pages talking to Cubicle | The server listens on `127.0.0.1` only and rejects requests whose Host or Origin isn't local, which blocks DNS rebinding and cross-site requests. |
| Other programs posing as an agent | Each agent's MCP endpoint needs a secret that is new every run. It's passed to Claude Code in a file only you can read, never on the command line. |
| Secrets in prompts | Cubicle never reads `.env` files into prompts. Agents ask for keys through "Needs you". |

## What it doesn't protect against

- **Allowed commands run on your machine.** Workers may run your tests and `npm install`, which can run package install scripts. Use Cubicle on code and dependencies you trust. Docker sandboxing is on the roadmap.
- **Prompt injection from the repo.** An agent reads your files; text in them could try to steer it. The allow-list and the review gate limit what it can do, and you review every PR.
- **Local users with your permissions.** Anyone who can act as your user on this machine can already read `.cubicle/` and run commands as you.
