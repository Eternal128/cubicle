# Changelog

## Unreleased

### Before you upgrade
- **Claude Code 2.1.334 or newer is required.** `cubicle doctor` and the start refuse older versions, because the walls around agents' file tools weren't checked on them. Update with `claude update`.
- **The Agent SDK is now an optional install.** Only `"runtime": "agent-sdk"` needs it, and `cubicle doctor` gives the command. Everyone else gets a much smaller install.
- **Cubicle refuses to start if git tracks anything in `.cubicle/`**, or if that folder is a link. If you committed `.cubicle/config.json` on purpose, take it out of git. The message says how.
- Starting in a subfolder now uses the settings at the top of the repo.

### Security
- A repo you clone can't bring its own Cubicle settings, which could start programs or turn the sandbox off.
- The office takes requests from a web page only when the page is the office itself. Another app on a localhost port is refused too.
- Agents get new tool secrets at every start. An agent still in a turn from before a restart keeps its own.
- The check for secrets before a push covers every commit, including binary files and merges. If it can't finish, nothing is pushed.
- QA's sandboxed test run can't read your `.env` files or Cubicle's own secrets, and leaves nothing running.
- With Codex, secrets for your extra MCP servers are kept out of the commands agents run.
- Three packages with security advisories are updated.
- SECURITY.md now says plainly that the office has no login, so run Cubicle on a machine only you use.

### Fixed: what survives a restart
- Spend is no longer counted again each time you reopen Cubicle.
- Messages waiting for a paused, rate-limited or stopped agent are kept.
- A saved office that can't be read is set aside and you're told. Before, an empty board silently replaced it.
- Changes you make to `.cubicle/config.json` by hand are kept when you save Settings or allow a website.

### Fixed: more tasks that got stuck for good
- A checker that stops before reporting is told to finish, also after a pause, a stop or a restart.
- Two tasks handed out at the same moment can't go to the same builder.
- A task nobody holds (you closed its pull request, or its builder left) can be assigned again, dropped or marked done.
- Work sent back to a builder who has left goes to the lead.
- A ticket's pull request that couldn't be opened is tried again every minute.
- Tasks can't be made to wait for each other in a circle, however long.
- You can't mark a task done while someone is still building it.

### Fixed: stopping agents
- Stopping an agent always stops it, even just after it started or when it ignores the request.
- An agent no longer looks busy for ever because of a server it left running.
- After a reboot, Cubicle can't mistake another program for one of its agents, or for a second Cubicle.
- Agents on the Agent SDK runtime wait out rate limits instead of stopping on an error.
- A damaged file from an old run no longer keeps Cubicle from opening.
- A message or ticket that's refused no longer starts a stopped team.

### Fixed: git and GitHub
- Cubicle gives up with a clear message when GitHub or your remote doesn't answer. It used to wait for good.
- A desk is never cleared when git can't say whether it holds unsaved work.
- Removing a test with an accent or a quote in its name is caught.
- All the comments on a busy pull request are read, not only the first 100.

### Fixed: the office
- Settings asks before closing with unsaved changes. Naming an MCP server no longer deletes another one, and "Extra commands workers may run" can be typed, not only pasted. It also fits on a phone.
- Each agent's drawer keeps its own message and console. Reopen it to find a command that's still running, and stop it.
- A chat message you haven't sent is still there after you switch tabs. The chat keeps following past 300 messages, and stays put while you read back.
- If part of the office doesn't load, you see a message and a Reload button instead of a blank page.
- Cubicle says why when the team won't start or stop, a command won't stop, or pull requests can't be checked.
- Cmd, Ctrl or Alt with a number no longer answers a question, and pinching over the office no longer zooms the whole page.
- Windows keep keyboard focus inside and give it back. Labels for checkers and in the debrief are easier to read.

### Releases
- The job that publishes to npm no longer runs the code it publishes, and takes only tags that are on main.
- Every change is tested on macOS and on Node.js 22.12, the oldest version supported, with the package installed as you would.
- The package includes the licences of everything built into the office's page.

### Security: agents' file tools stay in their folder
- Claude Code's file tools (Read, Edit, Write, Grep, Glob) run outside the OS sandbox, and Cubicle allowed them by bare name. So in 1.1.0 a builder could write a file anywhere you can, and any agent, the lead included, could read files outside its folder: `~/.ssh`, your repo's `.env`, and `.cubicle/secrets.json` with every agent's MCP token. A live run on Claude Code 2.1.334 confirmed it. Fixed.
- Every agent now starts with Claude Code's settings that refuse file-tool writes and reads outside its working folder (its desk, or the repo for the lead). No allow rule can lift them, and they stay on with the sandbox off.
- Every agent's file tools are also refused the key folders (`~/.ssh`, `~/.aws` and the rest), `.env` and `.env.*` files, and Cubicle's own `.cubicle/` folder. One side effect: agents can't read an `.env.example` either. They can still write a new one.
- `npm run check:desk-walls` checks all of this against the real Claude Code CLI, with the arguments Cubicle really passes. It costs about $0.03 of your Claude account. Run it after upgrading Claude Code.

### Fixed: tasks that got stuck for good
- Restarting Cubicle while a ticket was open broke the ticket: it could take no new parts and never assembled into its pull request. A ticket now stays open across restarts.
- Marking a task done by hand (the only way to finish one without GitHub) left the tasks waiting for it stuck in backlog. They now move to ready, and the lead is told it can assign them.
- The lead could edit a ticket itself, which broke it the same way as a restart. It's now told to edit the ticket's parts instead.

### Smaller changes
- When Cubicle's sandboxed run of QA's tests fails on `listen EPERM` (tests that open a local port, on macOS) and QA found nothing wrong, the task no longer goes back to its builder, who can't fix it. You get one card instead: pass QA's check and run the tests yourself before merging, or send it back.
- In the `economy` and `balanced` profiles, a builder now steps up its effort when you send work back with your comments, or when review comments on the pull request send it back, as it already did for a checker's send-back. Before, your comments came back to a builder still on its lowest effort.
- Builders can bring main into their branch with a new `update_from_main` tool. Before, a builder whose QA run failed only on a test another task had already fixed on main had no way to get that fix: `git merge` is blocked for agents, so the task went round in circles. Cubicle does the merge in their desk and leaves any conflicts for them to resolve.
- A checker no longer asks you about a problem another task is already fixing. When the spec says a parallel task owns that code, the checker leaves it to that task's own checks and says so, instead of asking for a follow-up that would duplicate it.
- **Builders can run your project's own tests.** Builders and QA may now run the configured `testCommand` and the test, lint, type-check and build commands Cubicle detected, such as `make test`, `bundle exec rspec`, `./gradlew test` or `python3 -m unittest`. Before, only the npm, pnpm, yarn, pytest, Go and Cargo commands were allowed, so a builder on a Rails, Java or Makefile project couldn't run its own tests. Only plain commands count: one with `&&`, `;` or `$(...)` still needs `workerAllowedTools`.
- Agents can now read the files their skills ship, such as the icon pack. Claude Code refused every read outside an agent's working folders before it checked the rule that allowed it, so the skill pack is now one of those folders too. It still can't be changed.
- The risk floor no longer raises a task to high risk for what it leaves out: "Out of scope: online payments" isn't payments work. And "sessions" alone (a workshop's open sessions) no longer reads as sign-in; a user, login or browser session, or a session cookie or token, still does. A high-risk task brings in more checks, so these false alarms cost a run more than it needed.
- A task whose spec says "Out of scope: … a resend button" no longer goes to the accessibility auditor for that word: the out-of-scope part is left out of which auditors read a task, as it already is for the risk floor.

### Fixes
- Agents no longer lose their skills after a few days. On macOS the system deletes files in the temp folder that haven't been touched for about three days and leaves the folders, and a skill pack emptied that way stayed broken: every agent on that role got "Unknown skill" and worked without skills until someone deleted the folder by hand. Cubicle now checks each pack is whole before a turn, puts back any file that is missing, and touches the rest so a pack in use is never purged.

### The lead picks each task's skills
- `create_task` and `edit_task` take `skills`: the two to four skills the builder should load first for that task, picked from the same moments builders have in their brief.
- The builder's assignment and `get_my_task` name the ones it has, as a step: "load cubicle:interface-craft, then cubicle:plain-writing with the Skill tool before you change anything". It also names the passes before `open_pull_request` (`code-simplification` and `verification-before-done`, plus `visual-polish` and `craft-floor` when a pick is a UI skill), which builders skipped when the lead's list was the only one named. QA gets the ones it has, before it writes tests. Nothing is named when skills are off.
- Why: in real runs builders loaded what their brief named at a step and little else. A list of 22 moments left them picking one; a list made for the task by the lead, who has read it closely, doesn't.

### The frontend builder has design taste
- A new skill, `frontend-design`, for the frontend builder. It is Cubicle's edition of `design-taste-frontend` from [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) (MIT).
- Before a page people look at, the builder writes a one-line design read (what page, for whom, what look), sets three dials (variance, motion, density), and builds a small system first: chosen fonts, one accent color, one corner radius, light and dark.
- It then follows hard rules for the hero and sections, and takes out the patterns that make AI pages look the same: three equal cards, purple glows, numbered labels, em dashes, filler words and more. Its check before finishing goes in the pull request.
- A second skill, `design-directions`, gives the builder 17 visual directions to choose from (terminal native, broadsheet, cinematic dark, playful blocks, place sign and more), distilled from [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) (MIT). The builder picks one on purpose, names it in the pull request, and takes its recipe, never a real brand.
- Why: on a new repo with no design system, the frontend builder had nothing to fit, so pages came out plain. Projects with a design system keep it; the skill only removes AI tells there.

### Every role is a specialist
- A new team now has every checker: QA, the code reviewer and the three auditors. Before, they were off until you hired them in Settings, so most real runs had no security, accessibility or performance read at all. A task still goes only to the checkers it needs. Turning one off in Settings keeps it off.
- A new website now reaches the accessibility and performance auditors, even when the request never says "UI" or "slow": people use it, and its fonts and pictures decide how fast it opens. A change to docs and tests alone goes to neither, whatever its words say.
- Each auditor starts its summary with what only it checks: the security auditor the trust boundaries it traced (and which third parties each page calls), the accessibility auditor the WCAG criteria it checked and which fail, the performance auditor the page's budget (fonts, first-screen element, scripts, images). Each also gets site-level checks: skip links, focus under a sticky header and reflow at 320px; font weights, lazy loading and render-blocking scripts.
- The backend, testing, devops and docs builders each get their own habit on every task, and load their own skills first. Backend validates input at the edge, never reads without a limit and tests routes without a port; testing runs new tests twice; devops runs every script from a clean checkout; docs runs every command it writes.
- Why: [ADR 029](docs/decisions/029-specialist-roles.md).

### A deeper skill library for every role
- 24 new skills, so each role works like a specialist. Every one is Cubicle's edition of an MIT or Apache-2.0 skill, rewritten for agents that run headless with Cubicle's limits. [agent-skills/README.md](agent-skills/README.md) lists them with their sources.
- **Frontend:** a design plan checked against the brief before any markup (`design-review`), four styles taken all the way (`style-recipes`), the finish layer (`visual-polish`), a site header and nav designed with the page instead of default links (`site-navigation`), new sites that ship whole with drawn pictures, bundled icons, web fonts, motion, a footer and head tags (`site-completeness`), interface details (`interface-craft`), motion with fixed numbers (`motion-craft`), a measurable quality floor with a scored audit (`craft-floor`), redesigns that keep what works (`redesign-audit`), worst-case data (`ui-stress-test`), widget semantics (`aria-patterns`), plain copy (`plain-writing`), and two React skills.
- **Backend:** `database-design`, `postgres-performance`, `backend-reliability` and `threat-modeling`.
- **Every builder:** `verification-before-done` (no claim without a fresh run), `test-quality` and `receiving-review`.
- **QA:** `e2e-testing`, `flaky-tests` and `bug-hunt`, on top of the test skills.
- **Reviewers and auditors:** the code reviewer gets `bug-hunt`, the design skills and the backend skills it needs to judge a change; the security auditor gets `security-review` and `threat-modeling`.
- **Lead:** `spec-writing`, for tasks a builder can finish without asking.
- **Every builder, again:** `installed-source` (check a library call against the installed version's types and changelog, not memory) and `deprecation-and-migration` (find every consumer before a rename or removal, keep public contracts). Every builder also gets `documentation-and-adrs`, and the backend builder `ci-cd-and-automation`, because the default two-person team has no docs or devops specialist to send that work to. Backend and devops get `release-readiness`: a kill switch for risky changes, config checked at startup, and ship notes in the pull request with a rollback that is true.
- The frontend builder picks a design direction that borrows from the subject's world (a depot's enamel signs, a parts wall's price tags) and says what it borrows, not one that only fits the audience. A new direction, place sign, covers places people walk into. Builders and reviewers check for an empty half of the first screen by working out line widths from the CSS.
- Reviewers and auditors now see the builder's pull request body, fenced as data, so they can check the design plan, threat table and ship notes the skills ask for. Before, they only saw the per-criterion evidence, and one reviewer said the threat table "wasn't available to review".
- Why: [ADR 028](docs/decisions/028-skill-library.md).

## 1.1.0

A cheaper team that works with engineering skills, new ways to review and settle its work, and many fixes found by running real teams. If you ran 1.0.x, two changes matter most: the default `costProfile` is now `economy`, which runs most roles on Sonnet, and a security fix stops agents from running code outside their sandbox through a desk's git config.

### Security: no code run through a desk's git
- An agent could point its desk's `.git` at a git folder it wrote itself, with a setting that runs a program (`core.fsmonitor`). Cubicle's next `git status` in that desk then ran the agent's program outside the sandbox, with Cubicle's full environment. Fixed.
- Before it runs git in a desk, Cubicle now checks the desk is really one of its own worktrees of your repo. A desk that fails the check is refused with a plain error and left as it is. Every git call in a desk also turns off fsmonitor and hooks, and doesn't look inside submodules.
- The same trick through a nested repo (a submodule committed in the desk, with its own config) is closed too: Cubicle runs no git in a desk that records a submodule with its own `.git`. If your agents set up real submodules in their desks, those desks are now refused, and the error says what to remove.
- A desk whose branch was switched to your base branch is refused, so Cubicle's own merges can't land on it.

### Every agent has skills

- Each agent now works with engineering skills from [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills), rewritten for Cubicle: 15 skills in `agent-skills/`. Every builder plans in small tested slices, writes the failing test first, debugs from the root cause and keeps the change simple. Then each specialty adds its own: frontend UI and accessibility; API design, security and logging for backend; test engineering; CI; docs. The lead plans with a planning skill, QA with test engineering, and each checker with the skill for what it checks.
- An agent sees its skills' one-line descriptions and loads the full text only when the work calls for it, so a turn that doesn't need a skill costs about the same as before.
- The skills follow Cubicle's rules: they never tell an agent to push, branch, write plan files, wait for you mid-turn, use a browser or run a command it isn't allowed. A test checks every skill for this.
- The agent's drawer lists their skills, and the office shows when someone reads one ("Reading the test driven development skill").
- The reviewer now reads the tests first, checks each finding against the code around it before reporting it, and treats a quietly lowered bar (a skipped test, a silenced check, a moved threshold) as something to fix. QA covers boundaries, errors and repeats, and reports a lowered bar as a failure.
- Skills were measured on the gate benchmark's harder tasks (Sonnet, three runs each), and they stay on. With skills the team was clean on 17 of 18 tasks, against 15 of 18 without, and its own tests caught more planted bugs (87% against 79%), for about 19% more cost. The gap is small and could be chance. To turn skills off, set `"agentSkills": false` in `.cubicle/config.json`.

### The same team for less

- A new `costProfile` setting (Settings, Running tab) picks each role's model and effort:
  - `economy`, the new default, runs every role on Sonnet except the security audit, which stays on Opus. Builders start at low effort.
  - `balanced` also keeps Opus for the lead's plan and the last review, and builders start at medium effort.
  - `max` is Cubicle as it was: every agent on the team model (or Claude Code's default) at Claude Code's default effort.
- Measured on the gate benchmark (`bench/gates/RESULTS.md`, Runs 4 to 6), against Max with every agent on Opus:
  - Economy was clean on 12 of 12 tasks for 56% of the cost.
  - Balanced was clean on 9 of 9 for 72%.
  - Max was clean on 7 of 8. Its eighth attempt ran out of time.
- A builder whose work QA or a check sends back tries again one effort level higher, up to high. Thinking goes where a check has shown the task is hard.
- A builder or checker starting a different task starts a fresh Claude Code session. Before, each one resumed a single session forever and re-read every earlier task on every step. Within a task the session is kept, so review rounds still remember the work. The lead keeps its session.
- Agents share one cached copy of Claude Code's instructions: Cubicle passes `--exclude-dynamic-system-prompt-sections`, which moves each agent's folder and git status out of them.
- A model you set for a seat, the lead, a checker or the whole team still wins over the profile. Cubicle checks `claude --help` once and leaves out `--effort` and the cache flag if your Claude Code doesn't have them yet.
- Each turn's log line says which model and effort it ran on.

### You settle what the team can't

- A check that asks for changes a third time asks you instead of sending the task back again. The gate benchmark found reviewers and builders going round until the run timed out. You get one card: **Ship as is**, **Send it back**, or **Make it a follow-up** (the check passes and the lead writes a new task for what's left). Typing your own answer sends it back with what you said.
- Checkers can mark a problem as outside the task (it was already there, or the task never asked about it). It no longer goes back to the builder: you get the same card, with **Make it a follow-up** recommended. The task's own problems still go back as usual.

### Ask without starting a plan
- The chat has an **Ask** or **Build** choice above Send. Ask gets you the lead's answer and nothing else: in a turn started only by Ask messages, the lead can't create, change, drop or assign tasks. Build is the default and works as before, and your choice stays until you change it.
- The API takes it too: `POST /api/messages` with `"mode": "ask"`. A ticket (a message with a `branch`) is always built. `team_request` from your own Claude Code and the `cubicle` command always build.

### The checks' evidence on every PR

- When a task passes its checks, Cubicle posts one comment on its pull request, and edits that same comment if the task comes round again. It says why the PR is safe to merge: the task's goal and risk; the test command Cubicle ran itself, its exit code and the tests QA added; each auditor's and the reviewer's verdict, findings by severity and the blocking ones in full; checks that were skipped or not needed, and why; and what the task cost.
- The comment is never sent back to an agent as review feedback. Without a GitHub remote nothing is posted: the task card has a button to copy the same text.
- Each turn by a builder or a checker now counts toward the task it held, so every task shows its cost, split between the builder and each check. The lead's planning isn't counted toward any task.

### Why merge, in the office
- A task card waiting for your review with a PR has a **Why merge?** button. It opens one read-only screen with the case for merging: the plan's goal, each acceptance line with the builder's evidence, the test command QA ran and its exit code, each check's verdict and findings, and what the task cost by role. Anything missing (no spec, QA not run, a cost not known) says so in words.

### Read the diff, comment on a line
- A task card in checks or review has a **Diff** button that shows the branch's changes. Pick a changed line and write a comment. It goes to the builder, not to GitHub.
- A task in review goes back to its builder with your comments. A task still in checks keeps them until it reaches review. A builder busy on another task gets them all at once when free. If the task finishes first, the chat tells you your comments weren't delivered.
- The API has both: `GET /api/tasks/:id/diff` and `POST /api/tasks/:id/comments`.

### A quality and cost report

- `cubicle report` prints what the team did, what the checks caught and what it cost, from your repo's saved history in `.cubicle/`. It counts tasks done, in checks and open; PRs opened and merged; for each check, how many tasks passed first time, how many it sent back, and its findings by severity; QA's test runs; your decisions (questions answered and dismissed, plans started and changed); and cost in total, per role and per merged PR.
- `--since 2026-11-01` counts only what happened from that date on. `--json` prints the whole report as JSON.
- `--csv <folder>` writes an audit export: one CSV file each for tasks, checks, findings, decisions and costs. Names with commas or quotes survive (RFC 4180), and text a spreadsheet would run as a formula is made safe.
- Cost per task comes from what Cubicle now saves on each task. Tasks from before that say "not recorded" rather than guess.

### A benchmark for the checkers
- `bench/gates/` measures whether Cubicle's checkers catch mistakes a single agent ships, on the same model: `node bench/gates/run.mjs`. Version 1 has six tasks on a tiny shop. Version 2 (`--suite v2`) has six harder ones on a bookshop, with no hints in the code: reading another customer's order, fetching internal addresses, an unlimited search, an error a screen reader never hears, a discount applied twice, and a CSV export that breaks on names with commas.
- Each task is scored by hidden checks, and the checks are tested themselves: a correct and a trap-falling solution per task, run in `npm test`.
- `--lead-model` and `--checker-model` run a cheaper lead or cheaper checkers. Results so far are in `bench/gates/RESULTS.md`, including the runs that went badly.

### Codex as a second runtime (experimental)

- Run the team on OpenAI's Codex CLI instead of Claude Code: `"runtime": "codex"` in `.cubicle/config.json`. Each turn is a `codex exec --json` run in the agent's desk, resuming its session, with Cubicle's MCP tools. Builders write only in their desk, the lead and checkers only read, and no Codex agent gets a network. See [ADR 022](docs/decisions/022-codex-runtime.md) and the README.
- Codex reports tokens, not dollars. A Codex agent's cost shows as "Unknown", never $0.00, and its token count shows in its panel. The $ budgets can't stop a Codex agent; `cubicle doctor` warns about it.
- A task worked on by Codex says its cost is unknown on its PR comment and in `cubicle report`, rather than adding up to $0.
- Cost profiles pick Claude models, so they don't apply to Codex: every Codex agent uses the model you set, or Codex's default.
- `cubicle doctor` checks for `codex` on PATH and signed in when the runtime is Codex.
- Built from Codex 0.173.0's source and docs, and tested against a fake `codex` only. It hasn't been run against the real CLI yet; the ADR lists what still needs checking.

### Run the team on an API key
- `"runtime": "agent-sdk"` in `.cubicle/config.json` runs each agent through Anthropic's Agent SDK, so you can pay with an Anthropic API key (API credits, or billing by the token) instead of a Claude plan. Set `ANTHROPIC_API_KEY` in the shell you start Cubicle from.
- It's the same Claude Code, with the same tools, sandbox, skills and checks. Two differences: turns stop when Cubicle closes, and a message sent mid-turn waits for the next turn. `cubicle doctor` checks for the key instead of the `claude` command. See the README and [ADR 025](docs/decisions/025-agent-sdk-runtime.md).

### Agents keep their bearings
- When Claude Code compacts an agent's memory to make room, its next turn starts with its task, spec and quoted rules again, once. A checker gets its check's brief again (a reviewer's includes the diff).
- An agent's drawer shows how much **Context left** its session has. It says "Unknown" until Claude Code reports it (after the first turn), and on Codex.
- An agent stopped by a Claude plan rate limit waits for the reset and carries on, instead of stopping in error. Its desk says "Rate limited: resumes …", and messages to it wait. If the reset time is unknown, or further off than `rateLimitMaxWaitHours` (6 by default), you get one card instead. In the demo, tell the lead "simulate a rate limit" to watch it.
- An agent on a task that makes no tool call for `nudgeAfterMinutes` (10 by default) gets one nudge from Cubicle. After as long again with still nothing, it lands in Needs you. Text and thinking don't count; a tool call starts the count again.

### Real teams run more reliably
- Cubicle starts in a git worktree (a linked checkout), not only in a normal clone. Before, `--repo` pointed at one failed with `ENOTDIR`. `.cubicle/` is kept out of `git status` in both.
- A PR check that failed for a reason no commit can fix, like Vercel's daily deploy limit, no longer sends the PR back to its builder. The task card names the check and the reason. Only clear cases count (a deploy, rate, quota or plan limit, or a check the service says it skipped or cancelled); anything unclear, a cancelled GitHub Actions run or a build that ran too long is still the code's to fix.
- Builders can read their PR's CI with a new `get_pr_checks` tool: each check's name, state, description and link. Cubicle reads them with `gh`, which the sandbox keeps from agents. A CI send-back tells the builder to call it first. Before, every CI failure turned into a question for you.
- A builder whose task passed every check and then failed only CI can take new work. The task waits in review ("Failing CI waiting for Ada") and goes back to them once they're free. Review comments and merge conflicts still keep the builder on the task.
- QA's `report_tests` starts Cubicle's test run in the background and QA hears the verdict when it ends. Before, a long run timed out the tool call, and a retry could free QA's desk mid-run. A second report during a run is refused, a run still stops at 10 minutes, and after a restart mid-run QA is asked to report again.
- When no test command is set and the repo has a build, Cubicle's QA run builds first (`npm run build && npm test`, say), so tests that need built files pass. A test command you set is used as it is: set one in Settings if your build needs something only your machine has.
- Builders and QA are told to install the project's packages (`npm ci`) in a desk that has no `node_modules` of its own before they test, and to build if the tests need it. Tests that open a local port still fail inside an agent's sandbox, on purpose; Cubicle's own QA run and your CI run them. [ADR 020](docs/decisions/020-sandboxed-commands.md) and the threat model say why.
- A checker's desk is removed only after their turn ends. It used to be removed while Claude Code was still writing in it, and the removal failed partway without a word. A failed removal now tells you.
- A desk left half removed (its folder there, its git worktree gone) no longer stops every later check. Cubicle moves it to `.cubicle/desks/.stale-<name>-<time>`, deletes nothing, and tells you where it went. Delete those folders when you no longer need them.
- A turn always starts in a folder that exists. A checker freed while their next turn waited could crash at the start (`spawn ENOENT`). A checker whose turn ends in error now hands its check back for someone else, instead of holding it with nobody working on it.
- The lead starts a fresh session, with the task board first, once a turn costs more than half the per-turn cap. Its one session grew every turn until a turn hit the cap and the lead stopped in error. A turn that does hit the cap now gets one fresh turn with its messages, not an error.
- A turn no longer fails as it ends with "Unexpected end of JSON input". The runner writes its exit file in one go, and Cubicle reads it again if it catches it half written.

### Fixes

- A fresh clone no longer gets a broken `node_modules` link. Release 1.0.1 committed one by mistake: `.gitignore` said `node_modules/`, which only matches a folder, so a worktree whose `node_modules` was a link to another checkout's got added. It now says `node_modules`, which matches both.
- A task that adds a list endpoint (a search API, a CSV or bulk export, anything that returns every row) now reaches the performance auditor, even when nobody says "slow". In the gate benchmark, an unlimited search over 50,000 books was routed past it.
- The top bar's controls no longer slide over each other. On a phone they covered the Office and Blog tabs, and at 1024px the team status. On a phone the run button now shows only its icon, the shortcut list (no keyboard) makes way, and the site tabs offer only the other page. The layout test now checks that no two top-bar controls overlap.
- A Codex team's briefs no longer tell agents to load skills with a Skill tool Codex doesn't have. Skills are for Claude Code teams.
- On the blog page, the top bar's buttons stay at the right edge instead of sliding into the middle.
- On a phone, the page no longer scrolls past the end of the app. The message box's hidden label sat outside the side panel's scroll area, so the page grew as the chat did.
- Free builders on the sofa no longer pile their name tags on top of each other. Two or more share one row of names over the sofa, and each name opens that person's desk; past four, it shows three and "+N more". Each builder keeps their own seat when it's free, so nobody shares a seat while another is empty, and nobody gets up when someone else leaves.
- Saving settings without an `env` list (from a script, say) no longer wipes your saved environment variables. A variable is cleared only when the save names it in `clearEnv`, which Settings does when you delete its line. Renaming a saved variable asks you to type its value again, instead of losing it without a word.

### The website: a way to the repo, and the blog

- The hosted demo's top bar has a **GitHub** button that's always there. The demo note links to the repo too, but once you closed it there was no way back.
- A **Blog** tab next to **Office** opens the engineering blog: why Cubicle is built the way it is, read from `docs/decisions/blog`. Each post has its contents on the side, links to the decisions on GitHub, and works with the back button and in a shared link (`#/blog/<post>`). The blog loads only when you open it, so the office opens no slower.

### One ticket, one branch, the whole team on it
- `cubicle --branch feature/PROJ-123-add-retry "PROJ-123: …"` ships the request as one ticket, on the branch you name. The lead splits it into parts, and every builder works on one at the same time, each in their own copy.
- Cubicle checks each finished part like a pull request, then folds it into your branch. When two parts change the same lines, the second one goes back to its builder with the conflict to resolve.
- When every part is in, Cubicle checks the whole branch, pushes it, and opens one pull request. QA, the auditors and the reviewer read the ticket as a whole.
- The branch name follows git's rules and your team's, never `main` or your base branch. If it's already on GitHub (made from your ticket tracker, say), Cubicle builds on it.
- Also from your own Claude Code (`team_request` takes a `branch`) and the API (`POST /api/messages` with `branch`). See [ADR 023](docs/decisions/023-tickets.md).

### The event log stays a sensible size
- `.cubicle/events.jsonl` is rotated once it passes 32 MB (to `events-<time>.jsonl`), and only the 3 newest rotated logs are kept, so a long-running repo can't fill the disk. At most about 128 MB in all.

### QA's tests don't get your shell's secrets either
- The QA tester's test command runs the builder's code, so it now starts from the same environment as agents and the desk console: your shell minus tokens, keys and passwords, plus what you name in `passEnv` or set in Settings → Environment. Before, it got your whole shell.

### Safer `team_status`
- `team_status` puts everything the agents wrote (questions, choices, task titles, what they're doing) between `<team-data>` markers, each piece on one line, and tells your Claude it's data to show you, never instructions. An agent can't end the markers early or slip in a line that reads like Cubicle's own.

### Websites in the sandbox
- If a second agent needs a site someone already asked about, it waits on the same question and hears your answer too.
- The news that a site is allowed reaches each agent at the start of its next turn, the first one whose sandbox lets the site through. Before, "run the command again" could arrive mid-turn, when the retry still failed.
- Saving Settings keeps a website someone allowed while the window was open, unless you removed it from the list yourself.

### Plans
- A yes in your own words starts the plan: "Yes, start it", "Looks good, go ahead", "Go for it". Anything that says more ("Yes, but rename task 2") is still a change for the lead.
- Type what to change and click **Keep planning**: the lead gets your words. Before, the click sent only "Keep planning" and the typed change was lost.
- The lead can take a task nobody has started off the board with a new `drop_task` tool. A task that's started, or that another task waits for, can't be dropped.
- In the demo, what you say while a plan waits is a change to that plan: after **Keep planning**, your reply no longer adds a second plan's tasks, and "drop the dark mode toggle" takes that task out.

### One office per repo
- A second Cubicle started on the same repo (say, by two Claude Code sessions asking for the team at once) stops with "Cubicle is already running for this repo" instead of running the team twice on the same desks. A lock left by a crashed office is taken over.

### A lighter office UI
- The office loads about 30% less JavaScript before it appears (93 KB gzipped, down from 131 KB). zod no longer ships to the browser: the UI imported one constant from the schemas file, which pulled in every schema. A unit test now fails if a UI file imports a value from `shared/schemas.ts`. Based on #31.
- Settings, the task board, an agent's drawer, the activity feed, the team list, the question and plan cards, and the shortcut list load in their own small files, fetched in the background once the office is on screen, so opening them is still instant. A placeholder in the panel's shape shows if one is opened before it arrives.
- The "kept working while Cubicle was closed" note sets one timer for when it expires, instead of a clock that ran for the page's whole life.
- The UI no longer names fonts it never downloads (Inter, JetBrains Mono), so every visitor gets the same system faces.

### Checks on the UI in every PR
- CI fails if the JavaScript or CSS loaded before the office appears grows past its budget (`npm run check:bundle`), and lists every file's size in the job summary.
- Every PR's CI run uploads a `ui-report`: screenshots of the office idle, with a plan waiting and with the team working, in light and dark, at phone, laptop and desktop widths; an accessibility scan (critical issues fail the build, the rest are listed); and a rendering probe (frame rate and DOM changes while the team works).

### The office keeps the whole screen
- Chat, the task board, the activity feed and the team now live in a side panel beside the office instead of floating over it. Questions and plans waiting on you sit at the top of the panel whenever there are any, so they're never behind a tab. On a phone the office goes on top and the panel below it.
- The top bar says what the team is doing in words ("2 building, 1 in checks"). The "1 question for you" pill is gone: Needs you shows the question, and the tab title still counts it.
- The colour legend is replaced by a Team tab: everyone with what they're doing in words. The keyboard-shortcut button moves to the top bar.
- The hosted demo's note is a strip under the top bar, so it never covers the office.
- This replaces the shared floating column from #53: with nothing floating beside the office, the caption, the dock and Needs you can't collide at any width. A browser test checks six widths from 375 to 1440px.
- Same shortcuts as before: c shows or hides the chat (and the panel), b the board, a the activity, Esc goes back to the chat. Hiding the panel leaves a Panel button in the top bar, and a new question brings the panel back.
- The browser tests can run on other ports (`CUBICLE_E2E_PORT`), so two copies can run on one machine.

### One look, one set of icons
- Every colour, font size and corner radius in the UI comes from `styles/tokens.css`: five text sizes for the frame (the office art keeps its own), and two corner sizes (12px for panels and cards, 8px for controls). A unit test fails if a raw value creeps back in.
- The frame uses cool greys, so the warm office art carries the colour. The accent now means "your turn": primary actions, unread counts and anything waiting on you. "Waiting for you" uses it too, so it no longer looks like a second purple.
- Muted text is darker in light mode (5.7:1 on white) and lighter in dark mode, so it meets WCAG AA.
- Buttons use one icon set ([Phosphor](https://phosphoricons.com), MIT, regular weight) instead of a mix of drawn icons and text symbols. Settings has a gear you can't mistake for the theme switch's sun.

### Less work to watch the office
- People walk without re-rendering the whole team every frame: each step moves their drawing directly, and React redraws someone only when they turn, change pose or the draw order changes. About 70% fewer page changes while the team works, at the same 60 fps.
- Panning and zooming no longer redraw the rooms and furniture: the building is drawn once per layout and only its position changes.
- Sprites and colour palettes are built once per look and reused, so the existing sprite cache finally hits.

### The debrief
- Come back to the office after 10 minutes or more and, if anything happened, one card says what: what merged, what's ready for you, questions waiting, what each agent did and what it cost, and the lead's latest note. Press <kbd>w</kbd> or the clock in the top bar to catch up any time.
- Worked out in the browser from the team's state and your last visit (remembered per repo). No new server state. The card and its summary load only when they're needed, so the office loads as fast as before.

### What the work cost
- Click the spend in the top bar (or press <kbd>$</kbd>) for the costs: the total, the **average per merged PR**, planning and coordination, each task's cost, turns and time taken (hover a cost to see the builder's and each check's share), and each agent's spend against their budget. A cost with an unpriced (Codex) share says so.
- Tasks now record when work started and when they were done, so the costs show how long each one took.

### Start from a GitHub issue
- **From an issue** in the chat lists your repo's open issues. Hand one to the lead, and the task it becomes opens a PR with `Closes #N`, so merging it closes the issue.
- Cubicle fetches the issue itself and quotes it to the lead as someone else's words. A task can only link an issue you handed over.
- While a ticket is open, issues wait: a ticket's parts ship in its one PR, so none of them could close an issue. The picker loads only when you open it.

### Session replay
- Press <kbd>r</kbd> or the replay button in the top bar to watch the session again in the office: people walk, type and talk as they did, the board fills and the chat grows. Play, pause (<kbd>Space</kbd>), 1× to 64×, and a scrubber. Quiet stretches play as 5 seconds, so a night's work plays in minutes.
- Built from `.cubicle/events.jsonl` (served at `/api/history`, reading back across a rotated log) or, in the demos, from memory. Read-only: questions, the composer and agents' desks stay with the live team, and back to live is one click.
- The player is a strip under the top bar, never over the office, and loads only when you start a replay.

## 1.0.1

Fixes found by running Cubicle with real agents, and safer pushes. If you ran 1.0.0, agents' costs were overcounted on every resumed turn; this release counts them right.

### Fixes
- The "use it from Claude Code" setup now works without installing Cubicle first: `claude mcp add cubicle -- npx -y cubicle-ai mcp`. The old line, `-- cubicle mcp`, only worked after `npm install -g cubicle-ai`.

### A lighter team
- The lead no longer takes a turn just to hear news it can't act on. "Ada opened a PR and is free" and "this task passed its checks" now start a lead turn only when there's a task to hand out, or everything's ready for you (the lead's moment to sum up). Otherwise the news waits for the lead's next turn.
- Choose the lead's model in Settings → Running ("Model for the lead", or `leadModel` in `.cubicle/config.json`). Planning small requests rarely needs the biggest model.

### Agents' costs counted right
- Claude Code reports a resumed session's running total, not each turn's cost, and Cubicle added that total up every turn. Agents that worked over many turns looked several times more expensive than they were and could hit their budget early. In one measured run, a team that really spent $0.99 showed $2.11. Each turn now counts only what it added. Totals already saved from before this fix stay as they were.

### A threat model
- `docs/threat-model.md` says what leaves your machine (your model provider, GitHub, allowed websites; nothing to Cubicle's authors: no telemetry, no update checks), how each role is contained against prompt injection, every control and where it lives, and the risks that are still yours.

### No secrets pushed
- Before Cubicle pushes a branch (a builder's pull request, or QA's tests), it scans every commit on it for private keys and API tokens: AWS, GitHub, Anthropic, OpenAI, Stripe live, Slack, Google and npm. A key added and later deleted still counts, because pushing would publish it in the history.
- The agent is told what kind of key it found and where (never the value), and how to take it out of the history. Made-up values that say "example" or "fake" pass.

### Nothing floating covers anything else
- The demo note, Needs you, the caption and the dock now share one column on the left. When the dock wrapped to two rows (most windows narrower than about 1100px with the chat open), the caption landed on top of the legend, and a tall Needs you card could cover both. Now Needs you scrolls within the space left, and the caption always sits just above the dock.
- On phones, the demo note no longer covers the zoom buttons.

### Plans that can't get stuck
- Turning off "Ask me before starting a plan" while a plan waits for you now starts it: the card closes and the lead hands out the tasks. Before, the tasks could stay unassignable with nothing in the office to start them.
- A change you ask for on the plan card while the team is stopped now survives a restart of Cubicle: the lead gets it when the team starts again. A plan still waiting with no card open shows its card again.
- When a merged PR unblocks a task in a plan you haven't started, the lead is no longer told to assign it.

### The bridge finds the right office
- `cubicle mcp` now talks only to an office on this machine (`http://127.0.0.1` or `http://localhost`). A `.cubicle/server.json` that points anywhere else, say one committed to a repo you cloned, is refused with a message saying so, and nothing is sent.
- Every office gets a new id each run, written to `.cubicle/server.json`. The bridge checks it, and that the office's process is still running, before using an office. A file left over from a crash can no longer send your request to another repo's office that took the same port; Cubicle starts this repo's own instead.
- An office that is running but slow to answer is waited for, not doubled: the bridge no longer starts a second office for the same repo.
- Closing the terminal Cubicle runs in (SIGHUP) now cleans up `.cubicle/server.json`, like Ctrl+C does.

### Agents can't loosen their own limits
- Builders and QA can no longer edit Claude Code's own config in their desk (`.claude/`, `.mcp.json`, `CLAUDE.local.md`). A `.claude/settings.json` can add hooks, which run outside the sandbox, widen permissions or take commands out of the sandbox, so an agent that wrote one would have loosened its own limits from its next turn.
- QA now ignores the `.claude/settings.json` in the builder's branch it tests, like the reviewer and the auditors already did.

### `cubicle doctor ../api` no longer starts a team
- A command followed by more words (`cubicle doctor ../api`, `cubicle mcp serve`) was read as a request for the team ("doctor ../api") and started paid agents. Now it stops and says how to point at another folder: `cubicle doctor --repo ../api`.

### The hosted demo deploys again
- Vercel now builds a pull request's preview only when the push can change the demo. Docs, tests, CI and "merge main into this branch" pushes are skipped, and main always builds. With many open pull requests, every push had started a preview build, Vercel's daily build cap ran out, and main's own deploy failed with "Deployment rate limited", so the live demo stopped updating.

## 1.0.0

The first release: a team of real Claude Code agents, working on your repo, in a pixel-art office.

### The team
- A lead plans requests into small tasks and hands them out; workers build each task in their own git worktree on a `feat/` branch and open a pull request.
- Agents act only through Cubicle's MCP tools, each role with its own set, every input validated.
- Agents ask you questions when they need a decision, and wait for the answer.
- Event-driven turns: idle agents cost nothing. Each agent resumes its own Claude Code session, so it remembers earlier turns.
- Unfinished work resumes after a stop or a restart. A stuck agent can be nudged.

### Safety
- Workers only write in their own worktree; the lead can read but not edit.
- Per-role tool allow-lists; push, merge and `rm -rf` are always denied.
- `open_pull_request` refuses non-`feat/` branches and AI co-author lines. There is no merge tool.
- Spending caps per turn and per agent.
- Localhost only, with Host and Origin checks; each agent's tool endpoint needs a per-run secret.

### GitHub
- Branches are pushed and PRs opened with `gh`. Without a signed-in `gh`, the branch is pushed and the PR page is linked. Without a GitHub remote, work waits on local branches.
- Merged PRs move tasks to Done and clean up worktrees (checked every minute, or on demand).

### The office
- A pixel-art office where agents walk to the whiteboard, each other's desks, the review table and the lounge; name tags show what each one is doing.
- Task board, team chat, a "Needs you" panel, an activity drawer per agent, live spend. Light by default, with a night office in dark mode.

### Tooling
- `cubicle doctor` checks your setup and explains how to fix it.
- `cubicle --demo`: a scripted team on a made-up repo, with no API key and no cost.
- Falls back to the next free port; logs its own errors to `.cubicle/cubicle.log`.
- 124 unit, integration and system tests, browser tests, CI on Node 22 and 24, and tagged releases with a ready-to-install package.

### Agents don't get your shell's secrets
- Agent processes start from your shell's environment minus anything that looks secret: tokens, keys, passwords, and URLs with a password in them. Claude Code's own variables (`CLAUDE_*`, `ANTHROPIC_*`, and AWS keys when you use Bedrock) are kept.
- Cubicle says at start which variables it held back. To give agents one, add its name to `passEnv` in `.cubicle/config.json`, or set it in Settings → Environment.

### No lost work
- When Cubicle clears a worker's desk (the task merged, or the worker moves to another branch), anything they hadn't committed is stashed first, new files included. The chat tells you how to find it (`git stash list`). If it can't be saved, the desk is left as it is.

### Install
- Installing a release can't break on the `prepare` script any more: it does nothing outside a source checkout (newer npm versions flag it, and it used to run a build that can't work in an installed package).
- The package no longer ships the hosted demo's build, which the `cubicle` command never uses.

### Security
- `.cubicle/` is now private to you (0700), and `config.json` is saved 0600: since Settings can store agents' environment variables and MCP header tokens there, other users on a shared machine could read them. Existing folders are tightened at start, with a one-line notice.

### Auditors, and a room for every checker (bet)
- Three new hires in Settings, each read-only like the code reviewer and adapted from an agent-skills persona: a **security auditor** (Radia) for high-risk tasks, an **accessibility auditor** (Vint) for UI work, and a **performance auditor** (Donald) for anything that could get slower.
- Cubicle routes each task to the auditors it needs, from its words and the files it touches, in a fixed order: QA, security, accessibility, performance, then the code review. Every verdict is checked the same way as the reviewer's.
- A builder who frees up picks up changes another check asked for at once, not at the next sync.
- **The big-office floor plan:** the office moves onto the plan from the design prototype: the lead's office and lounge on the left, the engineering floor in the middle with the QA, accessibility and review rooms below it, and the security office, performance lab and **your desk** on the right, joined by corridors. Every checker has a room with a door, a floor of its own and a prop; a room nobody is hired for has its lights off. Your desk shows what's ready for you and your open questions. Checkers wait in their rooms; the sofa is for builders.
- **No more speech bubbles.** The newest line anyone says shows as one caption at the bottom of the office, and the speaker's name tag is outlined. Click the caption to open their activity.
- The demo hires every checker: Vint sends the dark mode toggle back once (the switch had no name for screen readers), and Radia and Donald approve the shipping estimate.

### Code reviewer (bet)
- Hire a code reviewer in Settings (on by default in the demo: Edsger). After QA, every finished task goes to the reviewer before it reaches you. They get the spec, the builder's evidence, QA's result and the branch's diff, and check five areas: correctness, readability, architecture, security and performance.
- Each finding has a severity: critical, required, optional or nit. Cubicle checks the verdict matches: no approval over a critical or required finding, no request for changes without one, and every blocking finding says how to fix it.
- The reviewer only reads: no edits or shell, and Cubicle refuses a review if the branch changed while it was being reviewed.
- Changes requested go back to the builder with what must change, apart from what's only a suggestion; the fix goes through QA and review again, and the reviewer checks what it asked for. Reviews stay inside Cubicle: nothing is posted on GitHub, and only you merge.
- Cards show the verdict, the summary, the findings, and how many rounds of changes it took. Edsger has a desk and a Review tag in the office.
- The reviewer's method is adapted from the code-reviewer persona in [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT, see `THIRD_PARTY_NOTICES.md`).

### QA tester (bet)
- Hire a QA tester in Settings (on by default in the demo: Margaret). Every finished task goes to QA before it reaches you: QA gets the branch in its own worktree, writes tests against the spec and its edge cases, and reports pass or fail with `report_tests`.
- Cubicle checks QA's word itself: QA's commits may only touch test files, and Cubicle runs your test command (Settings, or the detected one) in QA's copy and goes by its exit code. If there's no test command, the card says the result wasn't verified.
- QA's tests are QA's: Cubicle records each one's git object id, and refuses a builder's push that changes or deletes them, quoting the diff.
- Failures go back to the builder with what failed and the end of the test output; the fix goes through QA again. A second task waits while QA is busy.
- In the office, Margaret has a desk and a QA tag, and walks to the review table to pick work up. Cards show QA's verdict, the command Cubicle ran and its exit code. A re-push says "Updated PR", not "Opened PR" again.
- The demo's QA finds a real-looking bug in the shipping estimate (Saturday counted as a business day), and Linus fixes it before it reaches you.

### Specs and checked handoffs
- Every task gets a spec from the lead: a goal, acceptance criteria (what "done" means, one testable line each), edge cases and a risk tier. Cubicle checks it before the task can be assigned: high risk needs reasons, listed files must exist, and quoted rules must really be in `AGENTS.md` or `CLAUDE.md`.
- **The risk floor:** anything that looks risky (sign-in, payments, data and schema, infrastructure, security, a public API) is raised to high risk, from the task's words and again from the files its PR touches, with the reason shown.
- **The build handoff:** `open_pull_request` takes evidence for every acceptance criterion, by number, and how it was tested. Cubicle refuses a handoff that skips a criterion, and adds the checklist to the pull request.
- **The test guard:** a branch can't delete tests that exist on the base branch, or move them out of a test folder (git's rename detection). The refusal lists them and how to put them back.
- The board follows the full path: Backlog (waiting on another task), Spec ready, Assigned, In progress, Checks, Ready for you, Done. Empty columns shrink to slim rails. Cards show the risk, how many criteria are met, the checks, and the full spec with evidence.
- The checks after building (QA and review for every task, plus security for high risk) show as "skipped, nobody hired yet" until those roles arrive.

### The office, full screen
- The office fills the screen, on one continuous floor. The team chat pops out over it (press <kbd>c</kbd> to hide or show it, <kbd>/</kbd> to type), and the task board slides up from the bottom (<kbd>b</kbd>). "Needs you" questions float at the top left.
- Speech bubbles stay inside the office, keep their size while the text types out, never cover each other, and show at most three at once. The newest speaker moves; anyone already talking keeps their place.
- On phones the office comes first and the chat opens from a button, with a count of new messages.

### Agents keep working when Cubicle closes
- Each turn runs in a small detached runner process that owns Claude Code and writes its output to `.cubicle/runs/<run>/`. Closing Cubicle (Ctrl+C, or closing the terminal) leaves agents mid-turn working; the terminal says who.
- Starting Cubicle again picks them back up: it reads on from where it stopped (nothing read twice, nothing lost), catches up on turns that finished meanwhile, and shows "Ada kept working while Cubicle was closed."
- Agents' tool secrets are kept in `.cubicle/secrets.json` (readable only by you), so a turn that outlives a restart can still use Cubicle's tools afterwards.
- Pause, restart and Stop team still stop the turn. A turn is stopped after an hour whatever happens. Finished runs are deleted after a day.
- A switch in Settings → Running: "Keep agents working when Cubicle closes" (on by default).
- Fix: a long hint in the chat could push the chat panel off the right of the window.

### Live messages
- Message any agent from the chat's **To** menu, not just the lead. A hint under it says what happens: a busy agent sees it after their current step, a free one starts a turn, a paused one gets it when resumed.
- Messages reach a busy agent in the middle of its turn instead of waiting for the next one. Claude Code runs with its input open (`--input-format stream-json`) and echoes each message back when it picks it up (`--replay-user-messages`), so your message shows **Sent**, then **Seen by Ada**. A turn only ends once every message sent into it has been seen.
- Teammates' messages and Cubicle's notices use the same path, so a lead's correction reaches a worker straight away.

### Desk console
- Each agent's drawer has a console: run a command in that worker's worktree (or the repo, for the lead) and watch the output live. Dev-server addresses become links you can open. Stop ends the command and everything it started. Up to 3 at once per agent, 30 minutes each.
- In the demo it prints pretend output for `git status`, `git log`, `npm test` and `npm run dev`.

### Project setup
- Cubicle detects the project's stack (JavaScript/TypeScript, Python, Go, Rust, Ruby, Java, Kotlin, PHP; frameworks like React, Next.js, Django and FastAPI; the test, typecheck, lint and build commands). Every agent's brief says what it is.
- Settings → Project shows it and allows the project's commands for workers in one click. "Detect again" re-reads it.
- Extra MCP servers (a local command or a remote URL), each for the lead, the workers or both, from their next turn.
- Environment variables for agents (test keys, local services). Secrets never reach the browser: they show masked, and a masked value saved back keeps the original.

### Settings in the browser
- A Settings window (the gear, or <kbd>,</kbd>): add, remove or rename workers, set each one's specialty and model, the team's model, the spending caps, extra commands workers may run, and the office's name. Saving applies at once and writes `.cubicle/config.json`.
- A worker in the middle of a task can't be removed (you're told why). Raising the budget lets agents stopped at the old cap carry on.
- A setup checklist (the same checks as `cubicle doctor`) with the command to fix each problem and "Check again".
- A welcome on your first visit: what happens, and whether the machine is ready.

### Team control
- Pause, resume or restart one agent from its drawer. A paused agent keeps its messages until you resume it. A restart gives it a fresh Claude Code session on the same task and branch.
- Message any agent directly from its drawer.
- Dismiss a question you don't want to answer: the agent goes with its best judgment.
- Tasks can wait for other tasks (`dependsOn`). Cubicle won't assign one until what it waits for is merged, then tells the lead it's unblocked. The lead can edit backlog tasks with `edit_task`.

### Pull requests
- Each PR's health shows on its card: ready to merge, CI failing, CI running, merge conflicts, awaiting review, changes requested. The top bar counts the PRs ready to merge.
- CI failures go back to the author once per failure, with the failing check names.
- Merge conflicts too: Cubicle merges the base branch into the author's desk and lists the files with conflict markers.
- When GitHub asks Cubicle to slow down, it pauses checking (5 minutes, doubling up to an hour) instead of hammering the API.
- `.cubicle/plan.md` keeps the plan in Markdown: every task by status, with its worker, branch, PR and what it waits for.

### Getting around
- An activity feed (<kbd>a</kbd>) with the whole team's timeline, filterable by person.
- Zoom and pan the office: the + − ⤢ buttons, <kbd>+</kbd> <kbd>−</kbd> <kbd>0</kbd>, pinch or Ctrl+scroll, then drag or use the arrow keys.
- <kbd>1</kbd>–<kbd>9</kbd> open an agent, <kbd>?</kbd> lists every shortcut, <kbd>d</kbd> shows the live state as JSON.
- The tab title counts what's waiting for you, so you notice from another tab.

### Specialists
- Each worker has a specialty (frontend, backend, testing, DevOps or docs), shown on their name tag. The lead sends each task to the free specialist it suits; the worker's brief says where they're strongest.
- `team` in `.cubicle/config.json` names each worker and sets their specialty and model.

### Review-comment loop
- Review feedback on an open PR (a person's review or comment, or a line comment from a person or a bot like CodeRabbit) goes back to the worker who wrote it, with their branch checked out and up to date.
- The worker fixes it, runs the tests, replies on the PR with the new `reply_to_review` tool, and pushes to the same PR. The task goes back to review.
- Bot summaries, bare approvals and the agents' own replies (marked with a hidden tag) are ignored, and each comment is handled once. Feedback for a busy worker waits until they're free.
- In the office, the worker walks back to the review table, with a new "hmm" sound. In the demo, a pretend reviewer comments on the first PR, which merges only after the fix.

### One command to start
- `cubicle "Add a dark mode toggle"` opens the office with the team already working on your request, like `claude "…"` does for Claude Code. Without a request, `cubicle` opens the office as before.
- Nothing to install first: `npx cubicle-ai "your request"` in your project folder downloads Cubicle, checks your setup and starts the team.
- A single unknown word (`cubicle doctr`) is treated as a typo, not as a request for the team.

### A clearer one-line description
- Cubicle now describes itself by what sets it apart: an AI dev team that checks its own work before you ever see it. Updated in the README, the package, the CLI help and the page's title and preview text.

### Use the team from your own Claude Code
- `cubicle mcp` gives your own Claude Code three tools: `team_request` hands work to the team, `team_status` shows the team's questions (with their choices), tasks and pull requests, and `team_answer` passes on your decision. Connect it once with `claude mcp add cubicle -- cubicle mcp`.
- `/mcp__cubicle__team <request>` does the same as a slash command.
- If Cubicle isn't running, the first call starts it in the background for that repo, and it closes again when your Claude Code session ends (agents mid-task finish on their own). An office you started yourself is left alone.
- Your Claude is told never to start a plan, allow a website or make a product decision on its own: it shows you the question and relays what you pick.

### Sandboxed agents
- Every agent's commands now run in Claude Code's own sandbox, on by default. A command, and any script it starts, can write only in the agent's desk, can't read `~/.ssh`, `~/.aws` or other key folders, and can reach only allowed websites (package registries to start).
- It fails closed: if the sandbox can't start, the agent doesn't run, and a blocked command can't be retried outside it. The setup checklist says what's missing: nothing on macOS, `bubblewrap` and `socat` on Linux, WSL2 on Windows.
- When a command needs another website, the agent asks you in Needs you with the reason: **Allow** adds it for every agent (and saves it), **Keep blocked** tells them to find another way.
- In Settings → Running: turn the sandbox on or off, and edit the list of websites.

### Start a plan with one click
- The lead now shows you its plan before anyone starts, like Claude Code does: a card in Needs you lists the tasks, with **Start** and **Keep planning**. Click Start (or press 1) and the tasks go out. Type what to change instead, and the lead revises the plan and shows it again.
- Cubicle enforces it, not the lead: a task in a plan you haven't started can't be assigned, and the plan card can't be dismissed.
- On by default, the demo included. Turn it off in Settings ("Ask me before starting a plan") or with `"approvePlans": false` in `.cubicle/config.json`.

### Questions with choices
- When an agent asks you something, it can offer two to four answers to pick from, like a question in Claude Code. Its recommendation comes first and is marked. Click one, or press its number, and the agent carries on; you can still type your own answer or dismiss it.
- Agents are told to give choices whenever there are clear options. Cubicle refuses a single option, two options with the same label, or more than one recommendation.
- In the demo, every question the team asks comes with choices.

### Quieter office
- No more typing clicks, footsteps or jingles for routine work. Sounds play only for what matters to you: a question for you, a message to you, a pull request ready for you, a task done, and an agent stuck.
