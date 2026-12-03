# 020: Sandboxed commands, with Claude Code's own sandbox

**Status:** Proposed. Adds to the tool allow-lists in the Safety section of the README.

## Context
Workers and QA run commands: tests, builds, installs. The allow-list limits which commands they can start (`npm test`, `npm run`, …), but not what those commands do. `npm run` can run any script in the repo, and a script can write anywhere you can, read your SSH keys and reach any website. Other agent tools solve this with a Docker VM per agent. That is strong, but it means Docker, a VM image and a sign-in before you can try anything. It also doesn't fit Cubicle's promise of one command to start.

Claude Code has its own sandbox for the commands it runs (Seatbelt on macOS, bubblewrap on Linux and WSL2). Every command, and everything that command starts, can write only in the working folder and temp, and can reach only listed websites through a proxy.

## Decision
1. **On by default, for every agent.** Cubicle passes the sandbox in each agent's `--settings`: writes only in its own desk, the network only to `sandbox.allowedDomains` (package registries to start, so installs work), and no reading `~/.ssh`, `~/.aws`, `~/.config/gh` and other key folders.
2. **Fail closed.** `failIfUnavailable` stops an agent from running unsandboxed when the sandbox can't start, and `allowUnsandboxedCommands: false` stops it retrying a blocked command outside. The setup checklist says what's missing (nothing on macOS; `bubblewrap` and `socat` on Linux; WSL2 on Windows) before anyone starts.
3. **A blocked website is a question, not a guess.** Agents ask with a `request_website` tool (the site and why). You answer with one click: Allow adds it to the list for every agent and saves it, and Keep blocked tells the agent to find another way. Cubicle never reads command output to decide a site was blocked, and never widens the sandbox on its own.
4. **You can turn it off** in Settings or with `"sandbox": { "enabled": false }`. The checklist then warns that commands run with your full access.

## Consequences
A script can't wipe your home folder, read your keys or send your code to a site you didn't allow, and there's nothing to install on a Mac. Checked by hand with Claude Code 2.1.333 on macOS: an allowed registry answers, `example.com` gets the proxy's 403, and a script can't write to your home folder or read `~/.ssh`. Limits:
- This is Claude Code's sandbox, not a VM. It covers commands only. Claude Code's own Read, Edit and Write tools follow its permission rules (Cubicle's allow-lists and accept-edits mode keep them in the desk), and MCP servers run outside it.
- Native Windows needs WSL2, or the sandbox turned off.
- The first time a project needs a new site, an agent stops to ask.
- Commands can't open local ports on macOS, so tests that need one run only in Cubicle's own test run and CI. We don't set `allowLocalBinding`: it also allows `0.0.0.0` and every loopback service, including Cubicle's API, which has no login. The owner confirmed this on 2026-12-03: ports stay blocked until the local API has a login. `test/unit/sandbox-ports.test.ts` locks it in. Cubicle does set `filesystem.allowWrite` to the OS temp folder and its real path (`/var/folders/...` and `/private/var/folders/...` on macOS), so temp writes work whatever `TMPDIR` is (I haven't confirmed which rule blocked them before). It's shared by every sandboxed command, so one agent could tamper with another's temp files. See the [threat model](../threat-model.md#why-sandboxed-commands-cant-open-localhost-ports).
- npm's cache moves to `/tmp/claude/npm-cache-<agent>`, because `~/.npm` isn't writable. That folder is shared temp: any sandboxed command can write to it. MCP servers, which run outside the sandbox, keep your own cache.
