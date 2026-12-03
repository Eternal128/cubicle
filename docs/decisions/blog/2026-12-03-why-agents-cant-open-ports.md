# Why my agents still can't open a port

*2026-12-03 · James William Hanzell · ADR [020](../020-sandboxed-commands.md)*

With the sandbox on, an agent running `npm test` in Cubicle's own repo saw 148 of 812 tests fail. I expected one setting to fix it. I didn't turn that setting on.

## The problem

[ADR 020](../020-sandboxed-commands.md) puts every agent's commands in Claude Code's sandbox. I guessed temp folders and ports. It was nearly all ports: 147 failures said `listen EPERM: operation not permitted 127.0.0.1`. The last was `npm pack`, which passes once npm's cache is somewhere writable.

## The option that looked right

Claude Code has `sandbox.network.allowLocalBinding`. The name suggests "local". Here is what it adds on macOS, from `@anthropic-ai/sandbox-runtime` 0.0.83, `dist/sandbox/macos-sandbox-utils.js`:

```js
if (allowLocalBinding) {
    profile.push('(allow network-bind (local ip "*:*"))');
    profile.push('(allow network-inbound (local ip "*:*"))');
    profile.push('(allow network-outbound (remote ip "localhost:*"))');
}
```

A command could listen on `0.0.0.0` and connect to every service on loopback. One of those services is Cubicle. Its API has no login, and it has a desk console that runs commands outside the sandbox. So an agent could likely walk out of its sandbox. I got there by reading the code, not by trying it, and the copy built into Claude Code may differ from the package I read.

## What I did instead

- Left ports blocked. Port tests run in Cubicle's own test run and in CI.
- Moved each agent's npm cache to temp (`src/server/runtime/claude-code.ts`):

```ts
return { ...env, npm_config_cache: `/tmp/claude/npm-cache-${agentId}` };
```

Moving the cache had a catch. The variable is set on the whole Claude Code process, and MCP servers run outside the sandbox. An `npx` server would then run packages from a folder agents can write. So those servers are given the real cache back.

## What it costs

Agents on macOS still can't run the whole suite. The cache folder is shared temp, so one agent could tamper with another's. Hooks in your own settings inherit the moved cache.

I'd look again if the local API had a login. Even then the setting would allow `0.0.0.0`, so that wouldn't be enough by itself.
