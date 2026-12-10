# The Cubicle engineering blog

An ADR says what we decided, in a page. These posts say how we got there: what I tried, what broke, what I measured, and why the answer is the one in the code.

Written by James William Hanzell ([@Eternal128](https://github.com/Eternal128)), who builds and maintains Cubicle.

## Posts

| Date | Post | ADRs |
| --- | --- | --- |
| 2026-12-01 | [Keeping a conversation open with a process that might outlive you](2026-12-01-turns-that-outlive-cubicle.md) | [010](../010-live-messages.md), [011](../011-turns-outlive-cubicle.md) |
| 2026-12-01 | [Never take an agent's word for it](2026-12-01-never-take-an-agents-word-for-it.md) | [012](../012-checked-handoffs.md), [013](../013-qa-tester.md), [018](../018-code-reviewer.md), [019](../019-auditors-and-rooms.md) |
| 2026-12-01 | [Sandboxing agents without Docker](2026-12-01-sandboxing-without-docker.md) | [020](../020-sandboxed-commands.md) |
| 2026-12-01 | [One import cost the office 38 KB](2026-12-01-one-import-cost-38-kb.md) | none (a performance fix) |
| 2026-12-02 | [One ticket, one branch, the whole team on it](2026-12-02-one-ticket-whole-team.md) | [023](../023-tickets.md), [007](../007-never-merge.md) |
| 2026-12-02 | [Giving every agent a craft, without giving it contradictions](2026-12-02-skills-for-every-agent.md) | [024](../024-agent-skills.md) |
| 2026-12-03 | [Why my agents still can't open a port](2026-12-03-why-agents-cant-open-ports.md) | [020](../020-sandboxed-commands.md) |

## When to write one

Write a post when a decision took research or real weighing of options, and the ADR can't hold the whole story. For example:

- you compared approaches and measured them;
- you read another tool's source or docs to see how it solved the same problem;
- the first design failed and the failure taught something;
- the answer is surprising, and someone will want to undo it later.

Small, obvious choices don't need a post. An ADR, or a good commit message, is enough.

## How to write one

| Rule | Detail |
| --- | --- |
| File name | `YYYY-MM-DD-<slug>.md`, in this folder. Add a row to the table above, newest last. |
| Where it shows | Here on GitHub, and on the hosted demo's Blog tab, which reads this folder. Start with `# Title`, then the italic line (`*date · author · ADRs*`), then the opening paragraph: the tab uses them for the list. |
| Voice | First person, as James. "I tried X. It broke because Y." |
| Start with the problem | What hurt, with a concrete example, before any solution. |
| Show the options | What else was on the table, and why it lost. Be fair to it. |
| Show the code | Short excerpts from the real files, with their paths. Never invented code. |
| Show the evidence | Numbers you measured, tests that prove it, what you checked live. Say which parts are guesses. |
| Say what it costs | Every decision has a price. Name it, and what would make us change our mind. |
| Link the ADR | A post explains a decision; the ADR is still the record. If a post changes a decision, write a new ADR. |
| Plain words | Same as the rest of the docs: short sentences, readable by a beginner, deep enough for an expert. |
