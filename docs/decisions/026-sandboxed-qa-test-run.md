# 026: Cubicle's run of QA's tests, sandboxed

**Status:** Proposed. Adds to [013](013-qa-tester.md) and [020](020-sandboxed-commands.md).

## Context
When QA reports, Cubicle runs the test command in QA's desk itself ([ADR 013](013-qa-tester.md)), so a task passes only if Cubicle saw its tests pass. That run started the branch's `package.json` scripts and test files, which agents wrote, with your full access: any file you can write, any website, every service on this machine. The agents' own commands run in Claude Code's sandbox ([ADR 020](020-sandboxed-commands.md)), but this run doesn't go through Claude Code. The threat model listed it as a known gap.

Claude Code's sandbox can't simply be borrowed. It's built into the `claude` binary, the Codex runtime doesn't have it, and its network goes through a proxy that Claude Code runs for the length of an agent's turn.

## Decision
1. **Cubicle wraps the run in the OS sandbox itself**, while the sandbox is on: `sandbox-exec` (Seatbelt) on macOS, `bwrap` (bubblewrap) on Linux. The rules are in `src/server/workspace/test-sandbox.ts`.
2. **It's narrower than the agents' sandbox**, since nobody is there to answer a question during the run:
   - Writes go only to the desk and a temp folder made for this run (set as `TMPDIR`, deleted after it). Not to the rest of temp.
   - The key folders the agents can't read (`~/.ssh`, `~/.aws`, …) are hidden here too.
   - **No network at all.** There's no website list, because tests that need the internet aren't repeatable. On macOS that includes loopback. Seatbelt can't carve one port out of `localhost:*`: we tried, and a deny for Cubicle's port doesn't win over an allow for all of them. Loopback reaches Cubicle's own API, which has no login. On Linux the run gets a private network namespace, so tests can open and call their own ports and reach nothing else, Cubicle's API included.
   - On macOS, it also can't start apps outside the sandbox (`open`, `osascript`), or read the keychain or the clipboard. launchd already refuses jobs from a sandboxed process. On Linux, `/tmp` and `/run` are emptied, which hides the unix sockets there (Docker's, the session bus, ssh-agent). A read-only mount doesn't stop a process connecting to a socket.
3. **Fail closed.** Where no sandbox can start (Linux without bubblewrap, or without user namespaces; Windows), the tests don't run. QA's check fails with the reason and the fix: install bubblewrap, or turn the sandbox off. Running unsandboxed is what turning the sandbox off means, and nothing else does it.
4. **The sandbox setting covers both.** Settings → Running, or `"sandbox": { "enabled": false }`, turns off the agents' sandbox and this one. The setup checklist says so.

## Consequences
A malicious test or `package.json` script in a PR can no longer write outside QA's desk, read your keys, or send anything anywhere when Cubicle checks QA's work. Checked on macOS 15 (Darwin 24.6): `test/integration/git-workspace.test.ts` runs a command that writes into your checkout, fetches from a server on 127.0.0.1 and reads a planted `~/.ssh` key, and none of it works. By hand, the same profile also stopped `open -a`, `osascript`, `pbpaste`, the keychain, a hard link to a file outside the desk, and binding a port. Limits:
- **On macOS, tests that open a port fail in Cubicle's run.** They already fail in the agents' sandbox ([threat model](../threat-model.md#why-sandboxed-commands-cant-open-localhost-ports)), so they now pass only in CI. That costs a lot in Cubicle's own repo. Run inside this profile, 33 of its 159 test files fail, all on `listen EPERM` (every test that starts the app's HTTP server), and the other 126 pass. So every QA run of Cubicle itself on a Mac fails, unless the test command leaves those files out or the sandbox is off. **Decided (4 Dec 2026): it stays strict for now, and the owner will revisit it later.** Seatbelt can't allow loopback minus one port: we tried a later deny, and `require-not`, and neither keeps a command off Cubicle's port while it may reach the others. In dev mode, Vite's port forwards to the API anyway. The ways forward are a login on Cubicle's API (then loopback can be opened for this run), or a setting that lets you trade loopback for these tests on your own machine. Linux doesn't have this problem.
- **Linux is checked by the unit tests of the bwrap arguments and in CI, not by hand.** CI installs bubblewrap. Where Ubuntu refuses it user namespaces, the integration test checks the refusal instead, and the CI log says which one ran.
- Tests that need the network (a real API, `npm install` in the test command) fail. Install before the run in the desk, or mock it.
- Tests that write to a fixed path outside the desk (`/tmp/foo` and not `$TMPDIR/foo`, or `~/.cache`) fail on a write error. npm's own log in `~/.npm` fails without stopping `npm test`, as in the agents' sandbox.
- The profile starts from "allow" on macOS and takes things away. A tighter "deny everything, then allow" profile is stronger, but it means keeping a long list of what Node, npm and test runners need on each macOS version.
