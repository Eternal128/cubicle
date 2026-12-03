# Sandboxing agents without Docker

*2026-12-01 · James William Hanzell · ADR [020](../020-sandboxed-commands.md)*

Cubicle's workers run commands on your machine: tests, builds, installs. For a long time the safety story was an allow-list. This post is about why the allow-list wasn't enough, why I didn't reach for Docker, and what I used instead.

## The hole in the allow-list

Every Cubicle role runs Claude Code with `--allowedTools` and `--disallowedTools`. Workers can run `npm test`, `npm run`, `pytest`, `cargo test` and a handful more. Some things are denied for every role, whatever the config says:

```ts
const ALWAYS_DENIED = ["Bash(git push:*)", "Bash(git merge:*)", "Bash(gh pr merge:*)", "Bash(rm -rf:*)", "WebFetch", "WebSearch"];
```

That list controls **which commands an agent can start**. It says nothing about **what those commands do**.

`npm run build` is allowed. `npm run build` runs whatever the `build` script in `package.json` says. The agent can edit `package.json`; it's in its worktree. So "the agent may run `npm run`" really means "the agent may run anything, one indirection away". The same goes for a `conftest.py`, a `build.rs`, a Makefile, or a `postinstall` hook in a dependency.

And "anything" includes reading `~/.ssh/id_ed25519` and posting it to a website. Not because the model is malicious, but because it might be following instructions it read in an issue, a README or a dependency's source. Prompt injection turns "the agent can run scripts" into "anyone who can get text in front of the agent can run scripts".

Pattern-matching command lines can't fix this. The fix has to be underneath the command: the operating system has to refuse the write or the connection, whoever asks.

## The options

| Option | Strength | Cost |
| --- | --- | --- |
| A Docker container or VM per agent | Strongest. Separate filesystem, network, process table. | Docker installed and running, an image to build or pull, mounting the repo in, and often a sign-in. Minutes before your first run. |
| A custom sandbox (seccomp, namespaces, `sandbox-exec` profiles) | Strong, and tailored. | A lot of platform-specific code that is very easy to get subtly wrong, in a project with one maintainer. |
| Claude Code's built-in sandbox | Good: OS-level limits on every command and its children. | Covers commands, not Claude Code's own file tools. Linux needs two packages. |
| Nothing beyond the allow-list | Zero setup. | The hole above. |

Other agent tools mostly pick the first row, and for a hosted product it's the right call. For Cubicle it breaks the first goal in `docs/plan.md`: anyone can try it in ten seconds. `npx cubicle-ai` should start a team, not a Docker pull.

I ruled out the custom sandbox quickly. Writing a correct seccomp filter or a macOS Seatbelt profile is a specialist job, and if I got it wrong, the failure is silent: everything works, and the protection isn't there.

That left Claude Code's own sandbox. Cubicle already runs every agent through Claude Code ([ADR 004](../004-headless-claude-code.md)), so this was a matter of turning it on and configuring it, not adding anything.

## How Claude Code's sandbox works

When the sandbox is on, Claude Code runs every Bash command inside an OS sandbox: **Seatbelt** (`sandbox-exec`) on macOS, **bubblewrap** on Linux and WSL2. The rules apply to the command and to everything it starts. So the `npm run build` script, the `node` it spawns, and the `curl` that script tries to run are all inside it.

- **Filesystem:** writes are allowed only in the working folder and temp. Reads can be denied for specific paths.
- **Network:** traffic goes through a proxy that only lets listed domains through. Anything else gets a 403.

The working folder for a Cubicle worker is its own worktree under `.cubicle/desks/<name>` ([ADR 001](../001-git-worktrees.md)). So the sandbox's write rule and Cubicle's "workers only write in their desk" rule line up exactly, with no extra config.

## What Cubicle passes

Each agent gets its sandbox in its `--settings` JSON. From `runtime/claude-code.ts`:

```ts
sandbox: {
  enabled: true,
  failIfUnavailable: true,
  allowUnsandboxedCommands: false,
  network: { allowedDomains: sandbox.allowedDomains },
  filesystem: { denyRead: SECRET_FOLDERS },
},
```

Each line is a decision.

**`failIfUnavailable: true`.** If the sandbox can't start (bubblewrap missing on Linux, say), Claude Code refuses to run rather than quietly running unsandboxed. A security feature that turns itself off when something is missing is worse than none, because you think you have it. `cubicle doctor` checks for the pieces before anyone starts: nothing extra on macOS, `bubblewrap` and `socat` on Linux, WSL2 on Windows.

**`allowUnsandboxedCommands: false`.** Claude Code can, by default, retry a command that failed in the sandbox outside it, with permission. In Cubicle there is no human watching each agent's permission prompts, so "with permission" would mean "always". Off.

**`allowedDomains`.** The default list is package registries only (`registry.npmjs.org`, `pypi.org`, `crates.io` and friends), so installs work and nothing else does.

**`denyRead`.** The sandbox lets commands read most of your home folder by default. Cubicle adds the folders where credentials live:

```ts
export const SECRET_FOLDERS = ["~/.ssh", "~/.aws", "~/.gnupg", "~/.config/gh", "~/.config/gcloud", "~/.azure", "~/.kube", "~/.docker", "~/.netrc"];
```

`~/.config/gh` is the one I care about most. The `gh` token there can push to every repo you own.

## A blocked website is a question

The first time a project needs a site that isn't on the list, a command fails. What then?

The tempting answer is to notice the 403 in the command's output and add the domain. I didn't, for two reasons. First, it means parsing an agent's text to decide what happened, which [ADR 002](../002-agents-act-through-mcp.md) rules out. Second, and more important: if the sandbox widens itself whenever something hits it, it isn't a sandbox.

So agents get one more MCP tool, `request_website`, with two fields, validated by zod:

```ts
export const requestWebsiteInput = {
  domain: websiteDomain.describe("The site a command needs and the sandbox blocked, e.g. api.stripe.com"),
  why: text(300).describe("Why the work needs it, in a sentence the human can judge"),
};
```

`websiteDomain` only accepts a bare domain, or `*.example.com` for subdomains. No paths, no ports, no IPs. The request shows up as an action item with two buttons. **Allow** adds it to the list for every agent and saves it to the config. **Keep blocked** tells the agent to find another way. Cubicle never widens the list on its own.

## How I checked it

I checked it by hand with Claude Code 2.1.333 on macOS, from inside an agent's desk:

- an allowed registry answered;
- `curl example.com` got the proxy's 403;
- a script could not write to my home folder;
- a script could not read `~/.ssh`.

This is a manual check, documented in the ADR. The sandbox itself is Claude Code's code, not mine, so Cubicle's tests (`test/unit/sandbox.test.ts`) check what Cubicle controls: that the settings JSON is built correctly for each role and config, and that it has no `sandbox` key when the sandbox is off.

## What it doesn't cover

I want to be exact about this, because a vague security claim is worse than none.

- **It's not a VM.** It covers commands. Claude Code's own Read, Edit and Write tools follow its permission rules instead. Cubicle's allow-lists and `acceptEdits` mode keep those inside the desk, but that's a different mechanism.
- **MCP servers run outside it.** Any extra MCP server you configure for your agents runs with your full access.
- **Native Windows needs WSL2**, or the sandbox turned off.
- **You can turn it off**, in Settings or with `"sandbox": { "enabled": false }`. Then `cubicle doctor` warns that commands run with your full access.

## What would change my mind

If people start running Cubicle on shared machines, or against repos they don't trust, a container runtime becomes worth its setup cost. The runtime is a port ([ADR 003](../003-ports-and-adapters.md)), so a Docker adapter can sit next to the Claude Code one, and the sandbox stays as the default for everyone else.
