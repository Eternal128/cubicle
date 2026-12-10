// The demo lead's "brain": turns whatever the visitor asks for into a plan
// of three small tasks, without any AI. Templates cover common requests (an
// online store, a blog, logins, a dashboard, an API...), and anything else
// gets a sensible general plan built from the request's own words. Pure and
// deterministic, so the demo always behaves the same for the same request.

import type { AgentSkill } from "../../shared/agent-skills.js";
import type { AuditGate } from "../../shared/checkers.js";
import type { Choice } from "../../shared/types.js";

/** The answers the demo's agents offer with each question, their pick first. */
const CHOICES: Record<string, Choice[]> = {
  "Should the shipping estimate count business days only, or calendar days?": [
    { label: "Business days only", description: "Skip weekends: the usual for delivery dates", recommended: true },
    { label: "Calendar days", description: "Count every day: simpler, but a date can land on a weekend" },
  ],
  "Should the cart be saved when visitors leave (in their browser), or start empty on every visit?": [
    { label: "Save it in the browser", description: "Visitors come back to what they picked", recommended: true },
    { label: "Start empty", description: "Simpler; nothing is kept on their device" },
  ],
  "Should posts show the author's name and photo, or stay anonymous?": [
    { label: "Name and photo", description: "Readers see who wrote it", recommended: true },
    { label: "Anonymous", description: "No author shown" },
  ],
  "How long should people stay signed in: one day, or 30 days?": [
    { label: "30 days", description: "Fewer sign-ins: the usual for most sites", recommended: true },
    { label: "One day", description: "Safer on shared computers" },
  ],
  "Which number matters most at the top: revenue, sign-ups or active users?": [
    { label: "Revenue", recommended: true },
    { label: "Sign-ups" },
    { label: "Active users" },
  ],
  "Should the API use REST with JSON, or GraphQL?": [
    { label: "REST with JSON", description: "Simple, cacheable, what most clients expect", recommended: true },
    { label: "GraphQL", description: "One endpoint; clients choose their fields" },
  ],
  "Should finished items be hidden, or shown crossed out?": [
    { label: "Crossed out", description: "You can see what's done", recommended: true },
    { label: "Hidden", description: "Only what's left stays on the list" },
  ],
  "Should the default be the system setting, or always light?": [
    { label: "The system setting", description: "Matches the visitor's device", recommended: true },
    { label: "Always light" },
  ],
  "Should the page test run in a real browser, or in a fast simulated DOM?": [
    { label: "Fast simulated DOM", description: "Quick, and runs anywhere", recommended: true },
    { label: "Real browser", description: "Slower, closest to what people see" },
  ],
  "Should the contact form email you, or save messages to a list you can read?": [
    { label: "Email me", description: "Messages arrive in your inbox", recommended: true },
    { label: "Save to a list", description: "Read them in one place later" },
  ],
};

/** Questions whose wording includes what the visitor asked for: matched by their shape. */
const CHOICES_BY_SHAPE: [RegExp, Choice[]][] = [
  [
    /be designed for phones first, or desktop first\?$/,
    [
      { label: "Phones first", description: "Most visitors arrive on a phone", recommended: true },
      { label: "Desktop first", description: "For tools people use at work" },
    ],
  ],
];

/** The options the demo's agent gives with a question, if it has any. */
export function choicesFor(question: string): Choice[] | undefined {
  return CHOICES[question] ?? CHOICES_BY_SHAPE.find(([shape]) => shape.test(question))?.[1];
}

export interface DemoTask {
  title: string;
  description: string;
  /** Files the worker reads, then edits (the last one is the test). */
  files: string[];
  test: string;
  commit: string;
  /** One task per plan asks the human something before building. */
  question?: string;
  /** A bug the demo's QA tester finds the first time it tests this task. */
  qaFinds?: { test: string; reason: string };
  /** What the demo's reviewer or an auditor asks to change the first time they read this task. */
  auditFinds?: Partial<Record<AuditGate, { file: string; line: number; issue: string; fix: string }>>;
  /** A hand-written spec (otherwise one is drawn from the description). */
  goal?: string;
  acceptance?: string[];
  edgeCases?: string[];
  /** The skills the demo lead picks for the builder. */
  skills?: AgentSkill[];
}

export interface DemoPlan {
  /** What the lead says once it has looked around. */
  intro: string;
  /** Files the lead reads before planning. */
  reads: string[];
  /** A short name for what's being built: "an online store". */
  topic: string;
  tasks: DemoTask[];
}

interface Template {
  match: RegExp;
  topic: string;
  intro: string;
  reads: string[];
  tasks: DemoTask[];
}

const task = (
  title: string,
  what: string,
  files: string[],
  test: string,
  commit: string,
  question?: string,
): DemoTask => ({
  title,
  description: `${what}\n\nDone when: it works in the browser, has tests, and \`${test}\` passes.`,
  files,
  test,
  commit,
  question,
});

/** The plan behind the demo's suggested request. Kept exactly, so the guided tour is always the same. */
export const POLISH_STORE_TASKS: DemoTask[] = [
  {
    title: "Add a dark mode toggle",
    description:
      "Add a light/dark switch to the header (src/layout/Header.tsx). Save the choice in localStorage and apply it before the first paint.\n\nDone when: the switch works, the choice survives a reload, and `npm test` passes.",
    files: ["src/layout/Header.tsx", "src/theme/theme.ts", "src/theme/theme.test.ts"],
    test: "npm test -- theme",
    commit: "Add dark mode toggle to the header",
    goal: "Let shoppers switch between a light and a dark store.",
    acceptance: [
      "A switch in the header toggles light and dark",
      "The choice is saved, and survives a reload",
      "The theme applies before the first paint, with no flash",
    ],
    edgeCases: ["No saved choice yet: follow the system setting"],
    skills: ["interface-craft", "aria-patterns", "test-driven-development"],
    auditFinds: {
      accessibility: {
        file: "src/layout/Header.tsx",
        line: 18,
        issue: "The switch is an icon-only button with no name, so a screen reader just says \"button\" (WCAG 4.1.2 Name, Role, Value).",
        fix: 'Add aria-label="Dark mode" and aria-pressed for its state. Check it with VoiceOver in Safari.',
      },
    },
  },
  {
    title: "Show a shipping estimate at checkout",
    description:
      "On the checkout page (src/checkout/Summary.tsx), show 'Arrives by <date>' using the rules in src/shipping/rules.ts.\n\nDone when: the estimate shows for every shipping option and has unit tests.",
    files: ["src/shipping/rules.ts", "src/checkout/Summary.tsx", "src/shipping/estimate.test.ts"],
    test: "npm test -- shipping",
    commit: "Show a delivery estimate at checkout",
    question: "Should the shipping estimate count business days only, or calendar days?",
    goal: "Tell shoppers when their order will arrive, before they pay.",
    acceptance: [
      "Checkout shows 'Arrives by <date>' for every shipping option",
      "The dates come from the rules in src/shipping/rules.ts",
      "Unit tests cover the estimate",
      "Checkout gets no slower: the estimate is worked out without a network request",
    ],
    edgeCases: [
      "Orders placed at the weekend",
      "Business days or calendar days: ask before building",
      "A postcode typed into the address form is sanitized before it's shown",
    ],
    skills: ["test-driven-development", "plain-writing", "security-and-hardening"],
    qaFinds: {
      test: "estimate.edge.test.ts › an order placed on a Saturday",
      reason: "It arrives a day early: Saturday is counted as a business day.",
    },
  },
  {
    title: "Add tests for the cart total",
    description:
      "src/cart/total.ts has no tests. Cover discounts, free shipping over $50, and rounding.\n\nDone when: the new tests pass and coverage for total.ts is above 90%.",
    files: ["src/cart/total.ts", "src/cart/total.test.ts"],
    test: "npm test -- cart",
    commit: "Add tests for cart totals",
    goal: "Make the cart total safe to change.",
    acceptance: [
      "Tests cover discounts, free shipping over $50, and rounding",
      "All the new tests pass",
      "Coverage for src/cart/total.ts is above 90%",
    ],
    edgeCases: ["An empty cart", "Totals that round to the cent"],
    skills: ["test-quality", "test-driven-development"],
    auditFinds: {
      review: {
        file: "src/cart/total.test.ts",
        line: 24,
        issue: "The rounding test rounds before it compares, so a total that's a cent out still passes.",
        fix: "Compare exact cents: expect(total(cart)).toBe(1999), not a rounded number.",
      },
    },
  },
];

const TEMPLATES: Template[] = [
  {
    match: /\bpolish\b|before launch/i,
    topic: "the store",
    intro: "Three small, independent pieces of work. I'll split them into one PR each.",
    reads: ["src/checkout/Summary.tsx", "src/cart/total.ts"],
    tasks: POLISH_STORE_TASKS,
  },
  {
    match: /e-?commerce|online (store|shop)|\bshop\b|\bstore\b|products?|\bcart\b|checkout|sell/i,
    topic: "an online store",
    intro: "An online store splits nicely: products, then a cart, then checkout. One PR each.",
    reads: ["src/App.tsx", "package.json"],
    tasks: [
      task(
        "Build the product listing page",
        "Add a products page with a grid of product cards (image, name, price, Add to cart button), reading from src/data/products.json.",
        ["src/data/products.json", "src/pages/Products.tsx", "src/components/ProductCard.tsx", "src/pages/Products.test.tsx"],
        "npm test -- products",
        "Add a product listing page",
      ),
      task(
        "Add a shopping cart",
        "Add a cart: add and remove items, change quantities, and show the total in a cart drawer from the header.",
        ["src/cart/cart.ts", "src/components/CartDrawer.tsx", "src/cart/cart.test.ts"],
        "npm test -- cart",
        "Add a shopping cart with a drawer",
        "Should the cart be saved when visitors leave (in their browser), or start empty on every visit?",
      ),
      task(
        "Add checkout with an order summary",
        "Add a checkout page: shipping details form, order summary with totals, and a confirmation screen.",
        ["src/pages/Checkout.tsx", "src/checkout/summary.ts", "src/checkout/summary.test.ts"],
        "npm test -- checkout",
        "Add checkout with an order summary",
      ),
    ],
  },
  {
    match: /\bblog\b|\bposts?\b|articles?|newsletter/i,
    topic: "a blog",
    intro: "A blog needs a list of posts, a page per post, and a feed. One PR each.",
    reads: ["src/App.tsx", "content/"],
    tasks: [
      task("Add the blog post list", "List posts from content/posts newest first, with title, date and a short excerpt.", ["content/posts/hello.md", "src/pages/Blog.tsx", "src/pages/Blog.test.tsx"], "npm test -- blog", "Add the blog post list"),
      task(
        "Add the post page with Markdown",
        "Render each post's Markdown on its own page, with a reading time and a back link.",
        ["src/lib/markdown.ts", "src/pages/Post.tsx", "src/pages/Post.test.tsx"],
        "npm test -- post",
        "Render posts from Markdown",
        "Should posts show the author's name and photo, or stay anonymous?",
      ),
      task("Add an RSS feed", "Generate /rss.xml with the latest 20 posts.", ["src/feed/rss.ts", "src/feed/rss.test.ts"], "npm test -- rss", "Add an RSS feed"),
    ],
  },
  {
    match: /log ?in|sign ?(up|in)|\bauth|accounts?|passwords?/i,
    topic: "accounts and logins",
    intro: "Logins come in three steps: the forms, sessions, then password reset. One PR each.",
    reads: ["src/App.tsx", "src/api/client.ts"],
    tasks: [
      task("Add sign-up and log-in forms", "Add sign-up and log-in pages with validation and clear error messages.", ["src/pages/SignUp.tsx", "src/pages/LogIn.tsx", "src/auth/forms.test.tsx"], "npm test -- auth", "Add sign-up and log-in forms"),
      task(
        "Add sessions and protected pages",
        "Keep people signed in with a session, and send signed-out visitors from private pages to log in.",
        ["src/auth/session.ts", "src/auth/RequireAuth.tsx", "src/auth/session.test.ts"],
        "npm test -- session",
        "Add sessions and protected pages",
        "How long should people stay signed in: one day, or 30 days?",
      ),
      task("Add password reset", "Add 'Forgot password?' with an emailed reset link and a page to set a new password.", ["src/pages/ResetPassword.tsx", "src/auth/reset.ts", "src/auth/reset.test.ts"], "npm test -- reset", "Add password reset"),
    ],
  },
  {
    match: /dashboard|analytics|admin|charts?|metrics|stats/i,
    topic: "a dashboard",
    intro: "A dashboard: the layout first, then the numbers, then a chart. One PR each.",
    reads: ["src/App.tsx", "src/api/client.ts"],
    tasks: [
      task("Lay out the dashboard page", "Add the dashboard page with a header, a sidebar and a responsive grid.", ["src/pages/Dashboard.tsx", "src/layout/Sidebar.tsx", "src/pages/Dashboard.test.tsx"], "npm test -- dashboard", "Lay out the dashboard page"),
      task(
        "Add the key metric cards",
        "Show four metric cards with this week's value and the change from last week.",
        ["src/dashboard/metrics.ts", "src/components/MetricCard.tsx", "src/dashboard/metrics.test.ts"],
        "npm test -- metrics",
        "Add metric cards to the dashboard",
        "Which number matters most at the top: revenue, sign-ups or active users?",
      ),
      task("Add a chart of the last 30 days", "Add a line chart of the main metric over the last 30 days, with a tooltip.", ["src/components/TrendChart.tsx", "src/dashboard/series.ts", "src/dashboard/series.test.ts"], "npm test -- chart", "Add a 30-day trend chart"),
    ],
  },
  {
    match: /\bapi\b|backend|endpoints?|server|database|\bdb\b/i,
    topic: "an API",
    intro: "An API: the data model, then the endpoints, then tests and docs. One PR each.",
    reads: ["package.json", "src/server.ts"],
    tasks: [
      task("Add the data model and migrations", "Define the tables and write the first migration.", ["src/db/schema.ts", "migrations/001_init.sql", "src/db/schema.test.ts"], "npm test -- schema", "Add the data model and first migration"),
      task(
        "Add the REST endpoints",
        "Add list, create, update and delete endpoints with input validation and clear errors.",
        ["src/routes/items.ts", "src/routes/validate.ts", "src/routes/items.test.ts"],
        "npm test -- routes",
        "Add the REST endpoints",
        "Should the API use REST with JSON, or GraphQL?",
      ),
      task("Add API docs and an OpenAPI spec", "Write an OpenAPI spec and a short docs page with examples.", ["openapi.yaml", "docs/api.md", "src/routes/openapi.test.ts"], "npm test -- openapi", "Add API docs and an OpenAPI spec"),
    ],
  },
  {
    match: /to-?do|task list|checklist|notes?\b/i,
    topic: "a to-do app",
    intro: "A to-do app: the list, saving it, then filters. One PR each.",
    reads: ["src/App.tsx"],
    tasks: [
      task("Add the to-do list", "Add, edit, complete and delete items, with keyboard support.", ["src/todos/TodoList.tsx", "src/todos/todos.ts", "src/todos/todos.test.ts"], "npm test -- todos", "Add the to-do list"),
      task(
        "Save to-dos between visits",
        "Keep the list after a reload.",
        ["src/todos/storage.ts", "src/todos/storage.test.ts"],
        "npm test -- storage",
        "Save to-dos between visits",
        "Should finished items be hidden, or shown crossed out?",
      ),
      task("Add filters for open and done", "Add All / Open / Done filters with counts.", ["src/todos/Filters.tsx", "src/todos/filters.ts", "src/todos/filters.test.ts"], "npm test -- filters", "Add open and done filters"),
    ],
  },
  {
    match: /dark ?mode|light ?mode|themes?\b/i,
    topic: "dark mode",
    intro: "Dark mode in three steps: the switch, remembering it, and checking contrast.",
    reads: ["src/layout/Header.tsx", "src/styles/tokens.css"],
    tasks: [
      POLISH_STORE_TASKS[0]!,
      task("Follow the system theme by default", "Use the system's light or dark setting until the visitor picks one.", ["src/theme/system.ts", "src/theme/system.test.ts"], "npm test -- theme", "Follow the system theme by default", "Should the default be the system setting, or always light?"),
      task("Check colour contrast in both themes", "Make every text colour meet WCAG AA in light and dark.", ["src/styles/tokens.css", "src/styles/contrast.test.ts"], "npm test -- contrast", "Fix colour contrast in both themes"),
    ],
  },
  {
    match: /tests?\b|coverage|\bci\b/i,
    topic: "tests",
    intro: "More tests: the core logic, the main page, then running them on every PR.",
    reads: ["package.json", "src/"],
    tasks: [
      task("Add tests for the core logic", "Cover the main functions in src/lib with unit tests, including edge cases.", ["src/lib/index.ts", "src/lib/index.test.ts"], "npm test -- lib", "Add tests for the core logic"),
      task("Add a test for the main page", "Render the main page and check its key content and actions.", ["src/App.tsx", "src/App.test.tsx"], "npm test -- app", "Add a test for the main page", "Should the page test run in a real browser, or in a fast simulated DOM?"),
      task("Run tests on every pull request", "Add a CI workflow that runs the tests on every PR.", [".github/workflows/ci.yml", "package.json"], "npm test", "Run tests in CI"),
    ],
  },
  {
    match: /landing|portfolio|homepage|home page|website|\bsite\b|\bpage\b/i,
    topic: "a website",
    intro: "A website: the hero first, then features and pricing, then a contact form. One PR each.",
    reads: ["src/App.tsx", "src/styles/tokens.css"],
    tasks: [
      task("Build the hero section", "Add a hero with a headline, a short pitch, a call to action and an image.", ["src/sections/Hero.tsx", "src/sections/Hero.test.tsx"], "npm test -- hero", "Add the hero section"),
      task("Add features and pricing sections", "Add a three-feature grid and a two-plan pricing table.", ["src/sections/Features.tsx", "src/sections/Pricing.tsx", "src/sections/sections.test.tsx"], "npm test -- sections", "Add features and pricing sections"),
      task(
        "Add a contact form",
        "Add a contact form with validation and a thank-you message.",
        ["src/sections/Contact.tsx", "src/contact/send.ts", "src/contact/send.test.ts"],
        "npm test -- contact",
        "Add a contact form",
        "Should the contact form email you, or save messages to a list you can read?",
      ),
    ],
  },
];

const FILLER = new Set(
  "i we you me my our please can could would like want wanna need to make build create add do a an the some new for with and of it that this just help app thing".split(" "),
);

/** The request's own words, minus filler: "can you build me a recipe finder" → "recipe finder". */
export function subjectOf(request: string): string {
  const words = request
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w));
  return words.slice(0, 4).join(" ") || "project";
}

const slug = (text: string) => text.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "feature";
const pascal = (text: string) =>
  text
    .split(/[^a-z0-9]+/i)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join("") || "Feature";

function genericPlan(request: string): DemoPlan {
  const subject = subjectOf(request);
  const name = pascal(subject);
  const dir = `src/${slug(subject)}`;
  return {
    topic: `the ${subject}`,
    intro: `I'll build the ${subject} in three steps: the data, the main screen, then polish. One PR each.`,
    reads: ["src/App.tsx", "package.json"],
    tasks: [
      task(`Set up the ${subject} data`, `Add the types and functions the ${subject} needs, with sample data.`, [`${dir}/model.ts`, `${dir}/sample.json`, `${dir}/model.test.ts`], `npm test -- ${slug(subject)}`, `Add the ${subject} data model`),
      task(
        `Build the main ${subject} screen`,
        `Add the main screen for the ${subject} and link it from the home page.`,
        [`${dir}/${name}.tsx`, "src/App.tsx", `${dir}/${name}.test.tsx`],
        `npm test -- ${slug(subject)}`,
        `Add the ${subject} screen`,
        `Should the ${subject} be designed for phones first, or desktop first?`,
      ),
      task(`Polish the ${subject}`, `Add loading and empty states, keyboard support and clear error messages.`, [`${dir}/${name}.tsx`, `${dir}/states.test.tsx`], `npm test -- ${slug(subject)}`, `Polish the ${subject}`),
    ],
  };
}

/** A GitHub issue the human handed over, from the hand-off message Cubicle writes. */
export function issueFrom(request: string): { number: number; title: string } | null {
  const n = /GitHub issue #(\d+)\./.exec(request);
  const title = /^> Title: (.+)$/m.exec(request);
  return n && title ? { number: Number(n[1]), title: title[1]!.trim().slice(0, 80) } : null;
}

/** One issue, one task, one PR that closes it. */
export function issuePlan(issue: { number: number; title: string }): DemoPlan {
  return {
    topic: `issue #${issue.number}`,
    intro: `Issue #${issue.number} it is. One task, and its PR will close the issue.`,
    reads: ["src/App.tsx"],
    tasks: [task(issue.title, `Resolve GitHub issue #${issue.number}: ${issue.title}.`, ["src/App.tsx", `src/issue-${issue.number}.test.ts`], "npm test", `Fix #${issue.number}: ${issue.title}`)],
  };
}

/** A plan for any request. */
export function planFor(request: string): DemoPlan {
  const template = TEMPLATES.find((t) => t.match.test(request));
  if (!template) return genericPlan(request);
  const { topic, intro, reads, tasks } = template;
  return { topic, intro, reads, tasks };
}

/** Every question the demo's agents can ask (for checking each has its choices). */
export function demoQuestions(): string[] {
  const all = [...POLISH_STORE_TASKS, ...TEMPLATES.flatMap((t) => t.tasks), ...genericPlan("a small web app").tasks];
  return [...new Set(all.flatMap((t) => (t.question ? [t.question] : [])))];
}

/** True for messages that aren't requests: thanks, greetings, "ok". */
/** Words too common to tell one task from another. */
const COMMON = new Set(["the", "and", "for", "with", "add", "make", "build", "new", "page", "please", "task", "that", "this", "its", "from", "into", "our", "your"]);

/**
 * The task the visitor wants out of the plan: they said drop (remove, skip…)
 * and named it by some of its title's words. Null when they didn't ask for
 * that, or it's unclear which task they mean.
 */
export function taskToDrop<T extends { title: string }>(said: string, tasks: T[]): T | null {
  if (!/\b(drop|remove|skip|cut|delete|ditch|scrap|forget|leave out|no need for|don't need|do not need|without)\b/i.test(said)) return null;
  const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2 && !COMMON.has(w)) ?? []);
  const wanted = words(said);
  const scored = tasks.map((task) => ({ task, score: [...words(task.title)].filter((w) => wanted.has(w)).length })).filter((s) => s.score > 0);
  const best = Math.max(0, ...scored.map((s) => s.score));
  const top = scored.filter((s) => s.score === best);
  return top.length === 1 ? top[0]!.task : null;
}

export function isSmallTalk(text: string): boolean {
  return /^(hi|hey|hello|thanks|thank you|ok|okay|cool|nice|great|yes|no|sure|lol|lmao)\b[\s!.?]*$/i.test(text.trim());
}

/**
 * The demo lead's spec for a task: its goal, what "done" means, and the files
 * to start with. Risk starts low; Cubicle's risk floor raises it when the task
 * touches something risky (sign-in, payments…), as it would for a real lead.
 */
export function specFor(task: DemoTask) {
  if (task.goal && task.acceptance) {
    return { goal: task.goal, acceptance: task.acceptance, edgeCases: task.edgeCases ?? [], risk: "low" as const, files: task.files.slice(0, -1), ...(task.skills ? { skills: task.skills } : {}) };
  }
  const [what = task.title, done = ""] = task.description.split(/\n\n/);
  const goal = (what.split(/(?<=\.)\s/)[0] ?? what).slice(0, 300);
  const doneWhen = done.replace(/^Done when:\s*/i, "").replace(/\.$/, "");
  const acceptance = [goal.replace(/\.$/, ""), ...doneWhen.split(/,\s*(?:and\s+)?|\sand\s/).map((s) => s.trim()).filter(Boolean)]
    .map((a) => (/^\S*[/.]/.test(a) ? a : a.charAt(0).toUpperCase() + a.slice(1))) // leave a leading file path as it is
    .slice(0, 4);
  return {
    goal,
    acceptance,
    edgeCases: task.question ? [task.question.replace(/\?$/, "") + ": as the human decides"] : [],
    risk: "low" as const,
    files: task.files.slice(0, -1),
  };
}

/** The demo builder's evidence for each acceptance criterion. */
export function criteriaFor(task: DemoTask, acceptance: string[]) {
  const testFile = task.files.at(-1) ?? "the tests";
  return acceptance.map((a, i) => ({
    criterion: i + 1,
    met: true,
    evidence: i === 0 ? `Done in ${task.files.slice(0, -1).join(", ") || "the code"}` : `Covered by ${testFile}; \`${task.test}\` passes`,
  }));
}
