# Keeping a conversation open with a process that might outlive you

*2026-12-01 · James William Hanzell · ADRs [010](../010-live-messages.md) and [011](../011-turns-outlive-cubicle.md)*

Two bugs looked unrelated for a while. They had the same root cause, and fixing them together gave Cubicle its strangest piece of code: a tiny process whose only job is to sit between Cubicle and Claude Code, talking to both through files.

## The two bugs

**Bug one: "stop, use purple" arrived too late.** Every agent turn in Cubicle is one run of headless Claude Code (`claude -p`). I'd send a message to a worker while it was halfway through a task. The message went into the agent's inbox and waited there. The worker finished the turn, doing the wrong thing the whole time, and only then read "stop, use purple instead". The inbox design ([ADR 005](../005-event-driven-turns.md)) was right for idle agents and wrong for busy ones.

**Bug two: closing the terminal threw away work.** Each turn was a child process of Cubicle. Press Ctrl+C, close the laptop lid with the terminal in the foreground, or restart Cubicle after changing a setting, and every turn in progress died with it. Claude Code might have been editing files for ten minutes; the next turn started over, reading the same files again and paying for it again.

Both come from the same shape: Cubicle owned the agent's process, and the conversation with it was one-shot. Prompt in on stdin, close stdin, read until exit.

## What other tools do

The obvious fix for both is a real terminal. JSM HQ, another multi-agent tool, runs each agent in a tmux session. You type into the agent's PTY, so mid-turn messages are free. tmux keeps the session alive when your terminal closes, so survival is free too.

I decided against it. Cubicle's office isn't a set of terminals. It's driven by Claude Code's **structured** output: `--output-format stream-json` gives one JSON object per line for every tool call, every bit of text, and the cost of the turn. That's how the office knows Ada is "Editing src/theme.ts", lights up her monitor, and keeps the cost meter honest. A PTY gives you the rendered screen instead. Getting structure back from that means parsing a TUI, which is exactly the kind of text-scraping [ADR 002](../002-agents-act-through-mcp.md) exists to avoid.

tmux is also one more thing to install, and it doesn't exist on Windows. Cubicle's promise is one command to start.

So the question became: can I keep stream-json, and still (1) talk to a turn while it runs, and (2) let it outlive Cubicle?

## Part one: keep the input open

Claude Code has an input mode to match its output mode. With `--input-format stream-json`, stdin takes one JSON user message per line, and it doesn't have to close after the first one. The turn prompt becomes the first message; anything that arrives later is written as another line.

That's the easy half. The hard half is knowing **when the turn is over**.

Without open input, a turn ends when Claude Code writes its `result` line. With open input, a `result` can arrive while a message I sent is still waiting to be picked up. If I close stdin at that point, the message is lost. If I never close stdin, the process never exits.

The flag that makes this solvable is `--replay-user-messages`. With it, Claude Code echoes every user message back on stdout, marked `isReplay`, **when it actually takes it into the conversation**. That echo is the acknowledgement I needed. It gives me a counter:

- `sent`: messages written after the prompt;
- `echoes`: replayed user messages seen on stdout, including the prompt's.

The turn is over at a `result` where every message sent has been echoed. From `src/server/runtime/runner.ts`:

```ts
if (msg.type === "user" && msg.isReplay) echoes++;
if (msg.type === "result") {
  readInput(); // a message may have just arrived
  // Done only when every message sent into this turn has been picked up;
  // otherwise Claude Code goes on to handle the rest.
  if (echoes - 1 >= sent) close();
}
```

The `- 1` is the prompt. The `readInput()` before the check matters: a message can land in the gap between the model finishing and the `result` line being written. Reading once more first closes most of that race. Whatever still arrives after close is recorded as `undelivered`, and goes to the inbox for the next turn. It is never silently dropped.

A result with unseen messages is "held back": Cubicle doesn't treat it as the end. Claude Code carries on to answer the late message, writes a second result, and only the last one ends the turn.

The echoes also give the UI something honest to show. Each message sent mid-turn gets an id, in order. The n-th echo after the prompt is the n-th id, so the UI can move a message from **Sent** to **Seen** at the moment the model took it in, not when I wrote it to a pipe:

```ts
if (event.type === "input_echo") {
  const id = echoes++ === 0 ? undefined : run.delivered[echoes - 2];
  if (id && !replay) yield { type: "seen", messageId: id };
}
```

I checked it live before trusting it: I sent a message while an agent was in the middle of a five-second shell command. The echo came right after the command returned, and the agent's next reply dealt with it. One step of latency instead of one turn.

## Part two: a runner that doesn't belong to anyone

With input open, the turn has state that matters: how many messages were sent, how many were echoed, where in the output Cubicle has read to. If Cubicle dies, that state dies with it, and so does the child.

The fix is to give the turn a different parent. Each turn now runs inside a small **runner** (`runtime/runner.ts`, about 140 lines, Node built-ins only). Cubicle starts it detached, in its own process group, so a Ctrl+C or a closed terminal can't reach it. The runner starts Claude Code and owns its stdin and stdout.

The runner and Cubicle don't share a socket or a pipe. They share a folder, `.cubicle/runs/<run>/`:

| File | Written by | What |
| --- | --- | --- |
| `spec.json` | Cubicle | What to run: command, args, env, prompt, time limit |
| `out.jsonl` | runner | Claude Code's stdout, appended as it comes |
| `in.jsonl` | Cubicle | Messages for the agent mid-turn, one `{id, text}` per line |
| `closed` | runner | Exists once the input is closed |
| `exit.json` | runner | Exit code, and ids of messages that came too late |
| `runner.pid` | runner | So Cubicle can stop it |
| `cursor` | Cubicle | Byte offset Cubicle has read `out.jsonl` to |
| `consumed` | Cubicle | This run has been read to the end |

Why files and not a socket? Because a file is the one channel that doesn't care whether the other side is alive right now. The runner can append to `out.jsonl` for twenty minutes with no reader. When Cubicle comes back, the bytes are there.

Both sides follow their file the same way: remember a byte offset, `stat` the file, read from the offset to the end, and only process up to the last newline. A half-written line stays for the next poll. Cubicle polls every 100 ms and the runner every 150 ms. Polling is a little wasteful. `fs.watch` is the obvious alternative, but its behaviour differs between macOS, Linux and network drives in ways that are hard to test, and a missed change event would stall a turn. A stat call ten times a second costs nothing worth measuring.

### Coming back after a restart

On start, Cubicle looks in `.cubicle/runs/` for any folder with a `spec.json` and no `consumed`. Each one is a turn that kept going (or finished) while Cubicle was away. It follows each from its saved `cursor`.

One detail is easy to get wrong. The cursor is written **after** each line is handled. If Cubicle dies between handling a line and saving the cursor, it reads that line again on restart. That's on purpose: seeing a line twice is the lesser harm, and losing one (a tool call, the final result) is worse. At-least-once, not at-most-once.

There's a second subtlety. The parser has to see the whole stream from the start to know things like which echo is which, but the UI must not get events it already showed. So the follower reads from zero and marks every line before the saved cursor as a replay. Replayed lines update the parser's state and the echo counter; they don't reach the UI:

```ts
const replay = lineStart < resumeAt;
// ...
if (!replay) writeFileSync(join(dir, "cursor"), String(offset));
```

### Knowing a runner is dead

A runner that exits normally writes `exit.json`. A runner killed with `kill -9`, or by an OOM, writes nothing. So the follower checks the pid in `runner.pid` with signal 0 when there's no new output, and treats a dead pid with no `exit.json` as the end. A runner that never wrote a pid within 15 seconds is reported as "The turn's runner didn't start."

### Stopping on purpose

Stop team, pause and restart are different from Cubicle closing. They should end the turn. The runner and Claude Code share a process group, so Cubicle sends `SIGTERM` to `-pid` and both go. The runner catches it, asks Claude Code to stop, gives it three seconds, then writes `exit.json` either way. Cubicle writes `consumed` first, so a fast restart doesn't pick the run up again.

## What happens to the agent while Cubicle is closed

This is the part I was least sure about. The agent keeps running: it can read, edit, run tests and commit inside its own worktree. But Cubicle's MCP server is gone, so its Cubicle tools (`update_task`, `open_pull_request`) fail. And Claude Code doesn't reconnect to an MCP server within a turn.

In practice this is fine. The agent finishes what it can, says it couldn't reach the tool, and ends the turn. On restart, Cubicle reminds the agent to open its PR. I tested this live: Ada committed `divide(a, b)` while Cubicle was closed, and opened the PR after the restart.

One more thing had to change for this. Each agent authenticates to Cubicle's MCP server with a per-run secret. A turn that outlives a restart needs that secret to still be valid, so the secrets are saved in `.cubicle/secrets.json` with mode `0600`. The MCP config the agent reads is in the run folder, not on the command line, where `ps` would show it to every user on the machine. It's deleted as soon as the run is consumed.

## What it costs

- A process and a folder per turn. Folders are cleaned up 24 hours after they're consumed.
- Polling: two `stat` calls every ~100 ms per live turn.
- One more secret on disk.
- A dependency on two Claude Code flags, `--input-format stream-json` and `--replay-user-messages`. If their behaviour changes, the echo count is the first thing that breaks, so the stream parser is tested against recorded transcripts.

## What would change my mind

If Claude Code grows a way to reattach to a running session over a socket, the runner can go. If the echo semantics change (for example, echoes arriving before the model actually reads the message), "Seen" would become a lie, and I'd rather show "Sent" than a wrong "Seen".
