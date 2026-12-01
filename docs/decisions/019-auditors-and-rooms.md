# 019: Auditors, and a room for every checker

**Status:** Proposed (bet). Builds on [ADR 013](013-qa-tester.md) and [ADR 018](018-code-reviewer.md).

## Context
The bigger-office design drew rooms for roles that didn't exist. With QA (013) and the code reviewer (018) real, the gaps were the specialist reads people ask for most: security on risky changes, accessibility on UI, performance on anything that could get slower. The agent-skills pack has a persona for each, but as prompts their rules are advice. And every role added more people, so the office was getting crowded: more desks on one floor, and a speech bubble over every head.

## Decision
1. **One family of read-only checkers.** The reviewer becomes one of four auditors that share everything 018 built: `submit_review`, the verdict rules, the task id, the read-only tools and `--setting-sources user`, the "branch moved on" re-look. Each has its own method, adapted from its agent-skills persona (MIT, credited in `THIRD_PARTY_NOTICES.md`):
   - **Security** (Radia): starts from where untrusted data comes in, says how a hole would be used, never suggests turning a control off.
   - **Accessibility** (Vint): ties every blocking finding to a WCAG 2.2 criterion, and never claims what a screen reader announces without testing it.
   - **Performance** (Donald): calls everything a likely impact and never invents a number.
   - **Code review** (Edsger): last, with every earlier verdict in front of it.
2. **Routing is deterministic.** `checkNeeds` reads the task's words and the files it lists or touches: high risk goes to security (the existing risk floor), UI work to accessibility (including server-rendered templates), anything that could get slower to performance. "No UI changes" rules a check out, not in. The order is fixed: QA, security, accessibility, performance, review. An auditor nobody hired is skipped, and the card says so.
3. **One check per checker, claimed before any wait.** A checker is marked busy before Cubicle sets up their desk, so two hand-offs at once can't both get them; a check left running with nobody on it goes back in the queue. Changes a check asked for reach a busy builder when their turn ends, not inside their `open_pull_request` call, because handing them back swaps the builder's worktree.
4. **The big-office floor plan, with a room per checker.** The office moves onto the floor plan from the big-office design prototype, at 80% of its size so people stay readable: three columns of rooms split by two corridors, with one across the middle.
   - Left: the lead's office and the lounge.
   - Middle: the open engineering floor (whiteboard, two rows of desks, the hand-in table where builders drop finished work), with the QA lab, accessibility lab and review room below it.
   - Right: the security office, the performance lab (the prototype's server room) and **your desk**, which shows what's ready for you and your open questions.
   - The prototype's meeting room, docs desk and research library are left out: no role works there yet.
   - Rooms have glass walls, doorways onto the corridors, a name plate and a prop. Every checker's room is on the plan; one nobody is hired for has its lights off and says so, like an empty desk.
   - Walks leave and enter rooms only through doorways, through no other room and across no desk (unit-tested for every pair of spots). Checkers wait in their rooms when free, so the sofa is the builders'.
5. **No bubbles.** What people say shows as one caption line (the newest only, with the speaker's name), and the speaker's name tag is outlined. Everything said is still in the activity feed and the agent's drawer.

## Consequences
A risky UI change can get four reads before you see it, each checked by Cubicle, and the office shows who's doing which. Costs: up to three more agent turns per build (and per fix), only for tasks that need them; the routing words will need tuning on real repos. The office is a bigger plan, so people are smaller when it fits a laptop screen (zoom and pan help). The caption shows one voice at a time, so overlapping lines are only in the feed.
