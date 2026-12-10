# 029: Every checker on by default, and a habit for every specialist

**Status:** Accepted. Builds on [ADR 019](019-auditors-and-rooms.md) and [ADR 028](028-skill-library.md).

## Context
Cubicle sells a team that checks its own work. Across 53 real runs, the security auditor joined 5, the performance auditor 4 and QA 19. The rest had none, because a checker was off until someone hired it in Settings, and nobody did. When they did join, the auditors approved 49 of 56 reads, and their summaries read like the code reviewer's: a generalist with a different title.

The builders had the same problem in a smaller way. A backend, testing, devops or docs builder got one sentence about its specialty and the same steps as everyone else. Skills it could load were listed, but nothing made it load them.

The websites the frontend builder makes (ADR 028, runs 49 to 52) never reached the accessibility or performance auditor: "Build the café website" says neither "UI" nor "slow".

## Decision
1. **Every checker is hired unless the config turns it off.** `hiredCheckers` fills in each checker the config doesn't mention. Routing (ADR 019) already sends a task only to the checkers it needs, so an idle auditor costs nothing. A checker turned off in Settings is saved as `enabled: false` and stays off.
2. **A new website is UI and performance work.** `checkNeeds` reads "website", "home page" and "landing page" as both, and "web fonts" as performance. A change whose files are all docs and tests needs neither: in the proof run, a README task that said "website" went to both auditors, and both said there was nothing to read.
3. **Each auditor signs its review with what only it checks.** The summary starts with the trust boundaries traced (security), the WCAG criteria checked and failed (accessibility), or the budget the files show (performance). A boundary or criterion not listed wasn't checked, and the human can see that. Each also has a "pages" line for whole sites.
4. **Each builder specialty has a habit and its own skills.** `SPECIALTY_CRAFT` gives backend, testing, devops and docs one line of what they do on every task, and the skills they load in step 1 every time. The habits are things a reviewer can check: tests run twice, scripts run from a clean checkout, every command in the docs run.

## Consequences
A fresh team does more turns per task: QA and the reviewer on every task, and an auditor where the words or files call for one. That is the product working as described; Settings turns a checker off for a cheaper team. The signature lines make an auditor's summary longer by one sentence, and make a lazy review easy to spot. The habits are prompts, so a builder can still skip one; QA and the reviewer are what catch that.
