# Threat model

What Cubicle protects, what leaves your machine, how each role is contained, and what's still up to you. It's written for the person deciding whether Cubicle may run on their company's code. If something here is wrong or missing, please report it privately (see [SECURITY.md](../SECURITY.md)).

## What leaves your machine

| Goes to | What | When |
| --- | --- | --- |
| **Your model provider** (Anthropic by default, or Bedrock, Vertex or a gateway you set up in Claude Code) | Each agent's prompts, the code it reads and its tools' output | Every agent turn. This is Claude Code's own traffic, under your Claude Code account and settings. |
| **GitHub** (only with a GitHub remote) | `feat/` branches Cubicle pushes, pull request titles, bodies and replies. Cubicle also reads PR status, reviews and checks. | When an agent opens or updates a PR, and once a minute while PRs are open |
| **Websites on the sandbox's list** (package registries to start) | Whatever an agent's command fetches: `npm install` and the like | When a command runs. Nothing else is reachable while the sandbox is on. |
| **Cubicle's authors** | **Nothing.** No telemetry, no analytics, no crash reports, no update checks. The UI loads no fonts, scripts or images from anywhere else. | Never |

The hosted demo runs entirely in your browser: the team is scripted, and it calls no server at all.

## What's protected

1. **Your code and your branches.** Agents never touch your checkout or your base branch.
2. **Your credentials.** That covers SSH keys, cloud credentials, GitHub and npm tokens, and the secrets in your shell.
3. **Your machine.** Files outside the agent's own folder, and the network.
4. **Your money.** Model spend.
5. **What gets merged.** Only you merge.

## The roles, and the lethal trifecta

Prompt injection is not solved. Any text an agent reads (a file in the repo, a dependency's README, a test's output) can carry instructions, and no model reliably ignores them. Following [Simon Willison's "lethal trifecta"](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/), the real danger is an agent that has all three of: **private data**, **untrusted content**, and **a way to send data out**. Cubicle's defence is architectural: limit what each role has, rather than hope the model behaves.

| Role | Private data | Untrusted content | A way out | How it's contained |
| --- | --- | --- | --- | --- |
| **Lead** | Reads the repo | Repo files, your requests | None: no shell, no WebFetch or WebSearch, no file writes | Read-only tools plus Cubicle's own. It can create and assign tasks, and message you and the team. |
| **Builders** | Their own copy of the repo | Repo files, dependencies, command output | Allowed websites, and the pull request itself | Their own worktree and `feat/` branch. Commands run sandboxed with no reading of key folders, and the shell's secrets are withheld. Push and merge are denied. The PR goes through the checks below. |
| **QA** | Its own copy of the branch | The branch's code, test output | Allowed websites, and QA's commits to the PR | Like builders, and it may change test files only. Cubicle re-runs the tests itself and doesn't take QA's word. |
| **Auditors and reviewer** | Read the branch and its diff | The branch, which a builder (or injected text) wrote | None: no shell, no edits | Read-only. They ignore the branch's own `.claude/` settings (`--setting-sources user`), so a branch can't change their hooks or permissions. |

The builders and QA still hold all three legs, in a narrowed form. That's what the remaining controls are for.

## Controls

| Threat | Control | Where |
| --- | --- | --- |
| An agent edits your checkout or base branch | Builders and QA work only in `.cubicle/desks/<name>` on their own `feat/` branch. The lead and auditors can't edit at all. | Worktrees; per-role tool allow-lists |
| A command, or a script it starts, writes or reads outside the agent's folder | Every command runs in **Claude Code's OS sandbox** (Seatbelt on macOS; bubblewrap on Linux and WSL2). It writes only in the agent's folder and temp, and can't read `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, `~/.kube`, `~/.docker` and other key folders. Checked by hand: an `npm run` script got "operation not permitted" writing to `~` and reading `~/.ssh`. | `agentSettings()` in `src/server/runtime/claude-code.ts`; [ADR 020](decisions/020-sandboxed-commands.md) |
| A command sends data to an outside site | The sandbox's network goes only to `sandbox.allowedDomains`. A request for another site is a question you answer; Cubicle never widens the list itself. | Settings → Running; `request_website` |
| The sandbox silently isn't there | `failIfUnavailable`: if it can't start, the agent doesn't run. `allowUnsandboxedCommands: false`: a blocked command can't be retried outside it. The setup checklist says what's missing before anyone starts. | `claude-code.ts`; `doctor.ts` |
| An agent reads your shell's secrets | Agents start from your environment minus anything that looks secret: tokens, keys, passwords, URLs with a password. You choose what to pass on (`env`, `passEnv`). | `agent-env.ts` |
| A key ends up in a pushed branch | Before any push (a builder's PR or QA's tests), Cubicle scans **every commit** on the branch for private keys and API tokens, and refuses. A key added and later deleted still counts. | `secret-scan.ts` |
| An agent points its desk's `.git` at a git folder it controls (`gitdir: ./evil`) so Cubicle's own git runs the agent's script (`core.fsmonitor`) with Cubicle's environment | Before any other git command in a desk, Cubicle checks it is really this repo's own worktree: same common git dir as the root, a git dir under `<common>/worktrees/`, pointing back at this desk. If not, it runs no git there, leaves the folder alone and says so. Git calls in desks also run with hooks and `core.fsmonitor` off. | `isOwnWorktree` and `NO_HOOKS` in `workspace/git.ts` |
| An agent commits a nested repo (a submodule entry) whose own config holds a clean filter: `git status`, `stash` and `merge` in the desk run git inside it, and that git reads the agent's config | Cubicle runs no git in a desk that records a submodule with a `.git` on disk, nor merges in a branch that would add one over such a folder. Status and diff also skip submodules. | `refuseNestedRepos` in `workspace/git.ts` |
| An agent moves its desk's HEAD onto your base branch, so Cubicle's own merges land there | Cubicle reads the desk's HEAD before running git there, and refuses one on the base branch. | `trustDesk` in `workspace/git.ts` |
| An agent runs something destructive | `git push`, `git merge`, `gh pr merge` and `rm -rf` are always denied. Chained shell commands (`&&`, `;`, pipes) need approval, which headless agents can't give, so they're refused. | `ALWAYS_DENIED` in `claude-code.ts` |
| Work starts before you agree | With "Ask me before starting a plan" (on by default), nothing is handed out until you click Start. Cubicle enforces it, not the lead's prompt. | `assign_task` refuses unstarted plans |
| Bad code reaches you | QA tests it against the spec. Security, accessibility and performance auditors and a code reviewer read it, each in its own context, separate from the builder's. Cubicle checks each verdict is consistent: no approval over a blocking finding. | Checks pipeline; [ADR 019](decisions/019-auditors-and-rooms.md) |
| Unreviewed code is merged | There is no merge tool, and there never will be. You merge. | — |
| Another program acts as an agent | Each agent's tool endpoint needs a secret that's new every run, passed in a private file, never on the command line. | `app.ts`, MCP server |
| A web page attacks the local server | It listens only on `127.0.0.1` and refuses requests whose Host or Origin isn't this machine, which blocks DNS rebinding and cross-site requests. | `http/server.ts` |
| Runaway spending | A cap per turn and per agent. At the cap, the agent stops and asks you. | Settings → Running |

## What's left to you (residual risks)

- **Injected instructions can still shape the code an agent writes.** Text in the repo or a dependency could steer a builder into a subtle backdoor. The checkers make that harder to miss, but they're models too and can be misled the same way. **Read the diff before you merge.** Treat a PR from Cubicle like one from a new contributor.
- **The pull request is a way out.** A builder can put repo content into a commit or PR body, and on a public repo that's public. The secret scan catches known key formats, not every sensitive string. Be careful running Cubicle on private code with a public remote.
- **Every website you allow widens the network.** Keep the list to what builds need. Allowing a domain anyone can write to (a paste site, an open bucket) re-opens the trifecta.
- **MCP servers you add run outside the sandbox**, with whatever access you give them. Add only servers you trust, and only for the roles that need them.
- **Claude Code's own file tools (Read, Edit, Write) follow its permission rules, not the sandbox.** The key-folder rule above covers commands and the scripts they start. Builders run in accept-edits mode for their own worktree, and Cubicle's allow-lists give no tool for writing elsewhere. Reads outside the worktree go by Claude Code's permission settings, so keep credentials in the usual key folders or a secrets manager, not loose in your home folder.
- **Cubicle's git still runs with your full environment.** Inside a real desk, other config keys that run commands (`core.sshCommand`, `core.pager`, `core.editor`, `credential.helper`, filter and diff drivers, `core.gitProxy`) could still run if an agent sets them where git reads them for a desk. The repo's shared config is out of an agent's reach, but the desk's own per-worktree folder (`<repo>/.git/worktrees/<name>/`, which holds `config.worktree`) is **writable under Codex**, and git reads `config.worktree` when `extensions.worktreeConfig` is on (sparse-checkout turns it on). A filter driver set there, plus a `.gitattributes` in the desk, would run on Cubicle's `git status`. Cubicle's desk check doesn't look inside that folder yet. Closing it (refuse a desk whose `config.worktree` holds keys outside a small allowlist, or stop granting the whole folder) is a follow-up for the owner to decide. Stripping secrets from git's environment is planned as a follow-up.
- **Cubicle's own check of QA's work runs outside the sandbox.** When QA reports, Cubicle runs the test command (`npm test`, say) in QA's desk itself, with your environment minus its secrets but without the OS sandbox the agents' own commands get. That runs the branch's `package.json` scripts and test files, which agents wrote, with your full file and network access. Read the branch's scripts before you let Cubicle check work you don't trust, or set the test command to one that runs in a container. Running it under the sandbox is a follow-up.
- **The local web UI has no login.** Anyone who can reach `127.0.0.1` on your machine (another user on a shared machine, or a local program) can use it. Run Cubicle on a machine only you use.
- **With the sandbox off**, or on native Windows, commands run with your full access. The setup checklist warns you.
- **The report's export holds task text and review findings.** `cubicle report --json` and `--csv <folder>` write task titles and descriptions, questions and your answers, and what the checkers found (which can describe a security hole in detail). They are only written where you say, on your machine, and CSV files are made readable only by you. Text that a spreadsheet would run as a formula gets a leading `'`, because agents write it and repo text can steer agents. Don't commit the export or share it more widely than the code.
- **Your model provider sees what agents read.** That's how Claude Code works. Use your company's provider setup (Bedrock, Vertex or a gateway) if your code must stay in your cloud.

## Why sandboxed commands can't open localhost ports

With the sandbox on, tests that start a server fail on macOS with `listen EPERM: operation not permitted 127.0.0.1`. Claude Code's setting for this is `sandbox.network.allowLocalBinding`. **Cubicle doesn't set it**, because it allows much more than 127.0.0.1.

In `@anthropic-ai/sandbox-runtime` 0.0.83 (read from the npm package; the copy built into your Claude Code may differ), turning it on adds these macOS rules:

| Rule | What a command could then do |
| --- | --- |
| `network-bind (local ip "*:*")` | Listen on any interface, including `0.0.0.0` |
| `network-inbound (local ip "*:*")` | Accept connections on it, including from other machines if your firewall lets them in |
| `network-outbound (remote ip "localhost:*")` | Connect to **every** service on this machine's loopback |

The last rule matters most. Cubicle's own web server is on loopback and has no login. A command with no `Origin` header could call it to run a desk-console command (which runs outside the sandbox), change the sandbox settings or answer its own questions to you. This comes from reading `http/server.ts` and `console.ts`; it hasn't been tried. In short, the setting would let an agent leave its sandbox.

So on macOS, tests that need a port can't run in a desk. They run in Cubicle's own test run and in CI. The local API still has no login; whether to add one is the owner's decision. Linux hasn't been tested. The owner confirmed this on 2026-12-03: ports stay blocked, and only temp writes were added (next section).

### Commands may write to the OS temp folder

With the sandbox on, Cubicle sets `sandbox.filesystem.allowWrite` to the OS temp folder and its real path: `os.tmpdir()` and `realpath(os.tmpdir())`. On macOS these differ (`/var/folders/...` and `/private/var/folders/...`) and the sandbox checks the real path, so both are listed. `os.tmpdir()` follows `TMPDIR`, so a `TMPDIR` set in your shell is used. Nothing else is added: not the home folder, not `/tmp` when it isn't the temp folder, and no network setting. With the sandbox off, the settings are unchanged.

The risk: that folder is shared. Every sandboxed command, from every agent, can write to it and read what's in it, so one agent could tamper with another's temp files or the npm cache above. It also holds other programs' temp files on a shared machine. Cubicle doesn't separate agents' temp folders.

### A new desk needs its own install

A desk starts with no `node_modules` and no build. Node then finds your checkout's packages, outside the desk, so Vitest fails with `EPERM` writing `node_modules/.vite-temp`. The package test fails with `expected [...] to include 'dist/server/cli.js'` because nothing is built. Builders and QA are told to run `npm ci` in the desk first, which writes only there and in temp. The sandbox isn't widened for this.

### npm's cache is in the temp folder

The sandbox blocks writes to `~/.npm`, so with it on, each Claude Code agent's npm cache is `/tmp/claude/npm-cache-<agent>`. A cache set in Settings → Environment wins. This adds no write access, but it carries a risk: `/tmp/claude` is writable by every sandboxed command and shared by all agents. One folder per agent stops accidental sharing, not a hostile agent, which could tamper with another's cache. On a machine with other users, one of them could own that folder first.

Your extra MCP servers run outside the sandbox, so they keep your own cache and don't run packages from that folder. Hooks in your Claude Code settings also run outside it and do inherit the moved cache: don't rely on `npx` there if that matters to you. Codex agents are unchanged.

## Supply chain

Cubicle's npm package is built by the release workflow and published with npm provenance, so you can check it came from this repo's CI. It has few runtime dependencies (the MCP SDK and zod), and the release ships prebuilt files with no install scripts.

## Reporting

Please report vulnerabilities privately, as described in [SECURITY.md](../SECURITY.md), not in a public issue.
