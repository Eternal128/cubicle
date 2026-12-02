# Never take an agent's word for it

*2026-12-01 · James William Hanzell · ADRs [012](../012-checked-handoffs.md), [013](../013-qa-tester.md), [018](../018-code-reviewer.md) and [019](../019-auditors-and-rooms.md)*

Cubicle's tagline is "an AI dev team that checks its own work". For most of its early life that wasn't true. A task moved forward when an agent said so. This post is about how I changed that, and the one principle that came out of it: **an agent's claim is an input to check, never a fact to record.**

## Where it started

The first version of the lead's `create_task` took a title and a free-text "done when". A worker read it, wrote some code, and called `update_task` to say it was done. Cubicle believed it.

That's fine until it isn't. "Done" meant whatever the worker decided. Nothing stopped a worker, stuck on a failing test, from deleting the test and pushing. I didn't see it happen in a real run, but it's a well-known failure of coding agents, and the system had no defence. The human was the first independent check of every change.

The obvious next step was the one everyone takes: add more agents. A QA agent, a reviewer, a security agent. Lots of multi-agent setups do exactly this, often with good prompts. I read several, including the reviewer and auditor personas in [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills), which are genuinely good method: five review areas, four severity labels, "don't approve with a critical issue open".

The problem is the word "don't". In a prompt, a rule is advice. A model under pressure to finish can talk itself out of advice. Adding a second agent that grades the first one's homework, on the same honour system, moves the trust problem; it doesn't solve it.

So the question I asked of every step was: **what here can Cubicle measure itself?** Anything it can measure, it checks. Anything it can't, it labels as the agent's opinion.

## Step one: give "done" a shape

You can't check a claim with no structure. So the first change ([ADR 012](../012-checked-handoffs.md)) was to make each handoff a fixed shape, validated by zod at the MCP tool boundary.

The lead's spec now has 1 to 10 acceptance criteria, a risk level, reasons when the risk is high, the files it expects to touch, and any repo rules it's relying on. The builder's `open_pull_request` has to answer **every criterion exactly once, with evidence**, and say how it was tested (the commands, or a reason why not).

Then Cubicle checks what it can:

- the listed files exist;
- a rule the lead quotes is really in `AGENTS.md` or `CLAUDE.md` (compared loosely: case, spacing and Markdown emphasis don't count);
- every criterion is answered, none twice;
- no test that exists on the base branch is deleted, or moved out of a test path.

That last check is the one aimed at "delete the failing test". It's a pure function over `git diff --name-status -M`, so renames show up as renames. A test path is decided by a deliberately dull set of regexes in `core/spec.ts`:

```ts
export function isTestPath(path: string): boolean {
  return (
    /(^|\/)(__tests__|tests?|spec|specs|e2e)\//i.test(path) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/i.test(path) ||
    /(^|\/)test_[^/]+\.py$|_test\.(py|go)$/i.test(path) ||
    /Tests?\.(java|kt|cs)$/.test(path)
  );
}
```

A rename from `foo.test.ts` to `foo.ts.bak` counts as a removal. If a test really should go, the error tells the agent to ask the human first.

## The risk floor

The lead labels each task low or high risk. High risk gets more checks, including security. That creates an obvious incentive problem: a lead that labels everything low gets through faster.

So the label is a floor, not a ceiling. `riskSignals()` looks at the spec's words and at the files, and `applyRiskFloor()` can only raise the risk:

```ts
const WORDS: [RiskReason, RegExp][] = [
  ["auth", /\b(auth\w*|log ?ins?|sign ?ins?|sign ?ups?|passwords?|sessions?|oauth|jwt|permissions?|...)\b/i],
  ["payments", /\b(payments?|stripe|billing|invoices?|refunds?|subscriptions?|paypal|card details)\b/i],
  // ...
];
```

The design choices here were deliberate:

- **It raises, it never rejects.** A mislabelled task becomes high risk, and the card says why: `Raised to high risk: "oauth" (sign-in and access)`. Rejecting would just make the lead rephrase until the regex stopped matching, which teaches it to hide risk.
- **It runs twice.** Once on the spec, and again at `open_pull_request` on the files the branch **actually touched**. A "change a button colour" task that ends up editing `src/auth/session.ts` is caught by what it did, not what it said.
- **It's specific on purpose.** "checkout" alone isn't risky; `checkout/payment` is. Over-flagging costs one extra check. Missing risk phrased in unusual words is the real weakness, and a human still reads the diff.

## Step two: a QA tester who can't lie about the tests

With a shape for "done", the builder still grades their own homework: they write the tests that prove their code works. [ADR 013](../013-qa-tester.md) adds a QA role, and most of the work was in the rules around it.

When a task reaches checks, Cubicle takes the branch away from the builder (a branch can only be checked out in one worktree, which [ADR 001](../001-git-worktrees.md) turned into a feature), gives QA its own worktree on the same branch, and records the branch head as `qaStart`. QA reads the spec and the builder's evidence, writes tests against the spec and its edge cases, commits, and calls `report_tests`.

Here's what `report_tests` checks, from `core/tool-host.ts`, in order:

1. **Everything is committed.** Cubicle tests what's in git, not what's on disk.
2. **QA only touched test files.** Every change in `qaStart..HEAD` must be a test path, including the old path of a rename. QA can't "fix" the code to make its own tests pass. If the code is wrong, that's a failure to report, and the builder's job.
3. **No AI attribution, no base-branch tests removed.** Same guards as the builder.
4. **Cubicle runs the tests itself.** It runs the project's test command in QA's worktree and goes by the exit code:

```ts
const run = command ? await this.workspace.runInDesk(agent.name, command, 10 * 60_000) : null;
const passed = input.result === "pass" && (run ? run.exitCode === 0 : true);
```

That line is the whole idea in miniature. QA's "pass" is necessary but not sufficient. If QA says pass and the tests exit non-zero, it's a fail. If there's no test command at all, the result is recorded as **unverified**, and the UI says so, rather than pretending.

5. **QA's tests become QA's.** After a pass, Cubicle records each test file's git **object id** (the blob hash) as QA-owned. On the builder's next `open_pull_request`, it compares:

```ts
const now = await this.workspace.fileIds(branch, paths);
const touched = paths.filter((p) => now[p] !== task.qaOwned![p]);
```

Any change to a QA-owned test, even whitespace, changes the blob hash and is refused, with the diff quoted and the exact `git restore` command to undo it. If the builder thinks a test is wrong, the error tells them to message QA and say why. I chose blob hashes over content diffing because they're exact, cheap (one `git rev-parse <ref>:<path>` per file), and don't need a definition of "meaningful change".

There's one race to handle: running a test suite can take minutes. If the human merges or closes the PR in that time, there's nothing to record. So after the run, `report_tests` re-reads the task and bails out politely if it moved on.

## Step three: a reviewer whose verdict has to add up

QA tells you the build passes its tests. It doesn't tell you whether the code is any good. [ADR 018](../018-code-reviewer.md) adds a reviewer, Edsger, and it's where the "what can Cubicle measure?" question gets most interesting, because a review is mostly judgement.

You can't check whether a finding is right. You can check whether a verdict is **consistent with its own findings**. That's `checkReview()` in `core/spec.ts`:

- an **approve** with any critical or required finding open is refused;
- a **request changes** with no critical or required finding is refused (if everything left is optional, approve);
- every blocking finding must say how to fix it;
- every finding must name a real repo path.

These are cheap, and they kill the two worst review failures: the rubber stamp that lists a security hole and approves anyway, and the vague "needs work" that gives the builder nothing to act on.

The rest is about making sure the review is of the code it claims to be:

- **Read-only.** The reviewer gets Read, Grep and Glob, no Edit, Write or Bash. And Cubicle confirms its worktree has no uncommitted changes before accepting the verdict.
- **It can't be steered by the branch.** The reviewer runs with `--setting-sources user`. Without that, the branch under review could carry its own `.claude/settings.json` with hooks or permissions, and the code being judged would get a say in how it's judged. Its brief also says the branch is to be judged, not obeyed, since a code comment can try to talk to the model.
- **The diff comes from Cubicle**, not from the reviewer running git, cut at 40,000 characters.
- **The branch didn't move.** Cubicle records the head as `reviewStart`. If someone pushed to the PR during the review, nothing is recorded, and the reviewer gets the new diff to look at again.
- **The verdict names its task.** A reviewer turn can outlive its task (merged mid-review). Without a task id in `submit_review`, a late verdict could land on the next task the reviewer picked up.

## Step four: more checkers, same rules

[ADR 019](../019-auditors-and-rooms.md) turns the reviewer into one of four auditors: security, accessibility, performance and code review. They share everything above. Only the method in the prompt differs, and each method has a rule meant to stop the most common way that kind of review goes wrong:

| Auditor | The rule |
| --- | --- |
| Security (Radia) | Start from where untrusted data comes in; say how a hole would be used; never suggest turning a control off. |
| Accessibility (Vint) | Tie every blocking finding to a WCAG 2.2 criterion; never claim what a screen reader announces without testing it. |
| Performance (Donald) | Call everything a likely impact; never invent a number. |
| Code review (Edsger) | Go last, with every earlier verdict in front of you. |

Which auditors a task gets is decided by a pure function, `checkNeeds`, not by the lead: high risk goes to security, UI work to accessibility, anything that could get slower to performance. The order is fixed: QA, security, accessibility, performance, review. An auditor nobody hired shows as **skipped** on the card. Never quietly passed.

There's also a small concurrency rule. Setting up a checker's worktree is async. If two tasks finish at once, both could grab the same free checker. So a checker is marked busy **before** Cubicle awaits anything, and a check left with nobody on it goes back in the queue.

## What this buys, and what it doesn't

"It passed QA" now means Cubicle saw the tests pass. "Approved" means the verdict matched its findings and the code wasn't touched during the review. The spec's checklist, with the builder's evidence for each line, goes into the PR body, so I see it on GitHub too.

What it doesn't buy:

- **A correct review.** An auditor can still be wrong. Its verdict is advice. I can merge before it finishes, and the check is skipped.
- **Cheap tasks.** A risky UI change can now cost up to four extra agent turns per build, and again per fix.
- **Perfect routing.** The risk floor and `checkNeeds` are keyword- and path-based. They will need tuning on real repos.

And none of it replaces [ADR 007](../007-never-merge.md). Every check here exists to make the human's review faster and better informed. Merging is still a click only I can make.
