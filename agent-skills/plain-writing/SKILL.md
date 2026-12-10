---
name: plain-writing
description: Writes interface copy, docs and task specs in plain words, and takes out the tells that make text read as machine-written (inflated words, "not X but Y", the rule of three, em dashes, hedging, sycophancy, signposting), each with its replacement. For the frontend builder (interface copy), the docs builder (docs and READMEs) and the lead (task specs). Use when you write or edit words a person will read.
---

# Plain Writing

> Cubicle's edition of `avoid-ai-writing` from wshobson/agents (MIT), with the writing section of `frontend-design` from anthropics/skills (Apache-2.0) and the copywriting rules of vercel-labs/web-interface-guidelines (MIT). Your brief's rules come first: if this skill and your brief disagree, follow the brief.

## When to use

- Interface copy: buttons, labels, headings, errors, empty states, toasts, dialogs.
- Docs: READMEs, guides, API docs, changelogs. `documentation-and-adrs` says what a doc must contain; this skill says how it reads.
- Task specs: the text you write with `create_task` and `edit_task`.
- Not for code, config, quotes or text someone else wrote and published. Report a tell there; leave the words alone.

## Before you start

1. Name the reader and what they need to do next. Name things by what that reader understands, not by how the system is built: "Notifications", not "Webhook config".
2. Read the project's existing words: UI strings, README, docs. Use its terms. One thing gets one name everywhere.
3. Give each element one job. A heading that also sells, or a button that also explains, does neither.

## 1. Interface copy

- **Buttons say what happens.** "Save changes", not "Submit". "Save API key", not "Continue". A verb first, 1-3 words.
- **One name per action through the whole flow.** The button says "Publish", the toast says "Published", the menu says "Unpublish". Never "Publish" on the button and "Your post is live" in the toast.
- **Errors say what happened and how to fix it**, in the interface's voice. They never apologize and are never vague. "Your API key has expired. Create a new one in Settings > API keys." Not "Oops! Something went wrong." Show it next to the field it is about.
- **Empty states invite action.** "No projects yet." plus a "Create project" button. Not a sad illustration and "Nothing here".
- **Never send people to the address bar.** "Add ?date=2026-03-02 to the address" in an empty state or error means a control is missing. Add the link that does it ("Previous day", "Next day"), or say plainly what the page shows. URL formats belong in the README.
- **Sentence case** for buttons, headings, labels and menus. If the project already uses another case everywhere, match it and say so in the PR body.
- **Numerals for counts:** "8 deployments", not "eight". A non-breaking space between number and unit: `10&nbsp;MB`. Money shows 0 or 2 decimals within one view, never both.
- **Active voice, second person.** "Install the CLI", not "The CLI will be installed". No "we" or "I" in controls.
- **In-progress labels** use the ellipsis character: "Saving…".
- **Specific beats clever.** Describe what something does; don't sell it. No jokes in errors.

## 2. Prose for docs

- **Lead with the point.** The first sentence says what the thing is or does.
- **Describe the thing, not the change.** "`parseLine` reads one line of the log", not "This function was added to replace the old parser". Changelogs, migration guides and ADRs are the exception.
- **Vary the rhythm.** When most sentences run 15-25 words, the text reads as machine-made. Mix 3-8 word sentences with 20-plus word ones. Some paragraphs are one sentence.
- **Lists for list-shaped content** (steps, parameters, comparisons), prose for reasoning. More than three headings in under 300 words, or eight bullets in under 200, is scaffolding. Headings say something ("Run the tests offline"), never "Overview" or "Key points".
- **At most one bold phrase per section.** If it matters that much, lead the sentence with it.
- **Name the actor** when it helps: "The server retries twice", not "Retries are performed".
- **Repeat the clearest word.** Not "token" then "credential" then "key" for one thing.
- **Each paragraph adds one new fact.** If you could cut 40-60% and lose nothing, cut it.
- **Never invent.** No number, name, date or mechanism you can't point to in the code or the task. Flag the gap instead.

## 3. AI-writing tells and their replacements

**Words**

| Replace | With |
|---|---|
| delve, dive into, unpack | look at, explain |
| leverage, utilize | use |
| robust, seamless, comprehensive | say what it survives, what step it removes, what it covers |
| crucial, pivotal, paramount | important, or say why |
| streamline, empower, facilitate | simplify, let, help |
| elevate, unleash, supercharge, revolutionize | say what changed |
| landscape, ecosystem, realm (as metaphors) | the field, the tools, the area |
| in order to, due to the fact that | to, because |
| serves as, boasts, features | is, has |
| genuinely, truly, really, actually (as intensifiers) | cut |
| best practices, actionable, learnings | name the practice, concrete, lessons |

Two or more of harness, navigate, foster, bolster, myriad, nuanced, cornerstone in one paragraph: rewrite the paragraph. A flagged word that is the precise term stays ("robust regression" in a stats doc).

**Phrases to cut**

- Openers: "In today's fast-paced world", "When it comes to", "In this guide, we will explore", "Let's dive in".
- Signposting: "Here's the thing", "It's worth noting that", "It is important to note", "Here's what's interesting", "Let's break this down".
- Transitions: "Moreover", "Furthermore", "Additionally". Restructure so the link is obvious.
- Closers: "In conclusion", "The future looks bright", "Only time will tell", "Happy coding!".
- Sycophancy and chatbot residue: "Great question!", "Certainly!", "You're absolutely right", "I hope this helps", "Feel free to reach out". Start with the substance.
- Vague authority: "Experts agree", "Studies show". Cite it or state the claim.

**Structures**

| Tell | Fix |
|---|---|
| "It's not X, it's Y"; "Not A. Not B. Just C." | State the positive claim. A spec list stays: "no dependencies, no telemetry". |
| Rule of three: "fast, simple and powerful" | Keep the one that matters. At most one triple per piece. |
| Em dashes, en dashes, a double hyphen as a dash | None. Use a period, comma, colon or parentheses. |
| Hedge stacks: "could potentially", "may possibly", "perhaps" | One hedge, only for real doubt: "May fail on Windows." |
| False concession: "While X is great, Y remains a challenge" | Name the problem and what to do about it. |
| Rhetorical question: "So what does this mean?" | Say the answer. |
| "Whether you're a beginner or an expert" | Pick the reader. |
| -ing tails: ", ensuring reliability", ", highlighting its importance" | Cut, or state the consequence. |
| Inflation: "marks a pivotal moment" | Delete the clause. If the sentence still works, it stays deleted. |
| "Three key takeaways" | Number a list only for a real count. |
| `- **Speed.** It is fast.` | `- **Speed:** builds in 2 s`, or plain prose. |
| Five bullets of bare noun phrases | Full, checkable claims. |
| Emoji in headings, Title Case Headings | Remove; sentence case. |

**How to pass over a draft**

1. Words and phrases, then structures, then rhythm last. Rhythm weighs most: uniform sentences survive every word swap.
2. Five or more word hits, three or more kinds of tell and uniform rhythm together: patching won't save it. Write the core point in one sentence and rebuild from there.
3. Re-read your rewrite. Transitions and inflation come back on the first pass.
4. A rewrite only cuts and sharpens. It never adds "I" where there was none, performed candor ("Let's be honest"), dashes, chopped fragments, or a fact the source didn't have.

## If you're building: interface copy

- Write real copy with the code, never lorem ipsum. Re-read every visible string against section 1 (`frontend-design` section 6 asks the same).
- List the action names in each flow (button, dialog title, toast, error) and check they match end to end.
- Check every error for what happened and what to do, and every empty state for one next action.
- If a test asserts on a string you changed, update it in the same commit.

## If you're building: docs

- Check every command, path, option and name against the code before you write about it.
- Draft, then run the pass in section 3. `documentation-and-adrs` lists what must survive an edit.
- Put facts you couldn't confirm in the PR body.

## If you're the lead: task specs

- Title in the imperative, naming the outcome: "Show an error when an upload is over 10 MB".
- Each acceptance line is one behaviour someone can check, with the exact string, number or state: "The button reads 'Save changes'". Never "The UX feels smooth".
- Quote exact interface strings when the words matter, so builder and QA test the same text.
- No hedges ("ideally", "maybe consider") and no warm-up paragraph. Real doubt is a question for `ask_human`, not a hedge in the spec.

## Red flags

- "Submit", "OK" or "Continue" on a button that does something specific.
- "Oops", "Sorry" or "Something went wrong" with no next step.
- One action with two names in one flow.
- An em or en dash anywhere.
- A paragraph you could paste into another project's README unchanged.
- A rewrite that adds a number, a name or an "I".

## Done when

- Every string and sentence you wrote passes sections 1 to 3, with no em or en dashes.
- **Builder:** the `open_pull_request` body lists copy you changed and any fact you couldn't confirm.
- **Lead:** every acceptance line is checkable and uses the project's names.
