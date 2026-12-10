// The auditors' rules that are pure: which tasks reach which auditor, what
// each is told, and that every one of them only reads.
import { describe, expect, it } from "vitest";
import { auditorBrief } from "../../src/server/core/prompts.js";
import { checkNeeds, checkRoute } from "../../src/server/core/spec.js";
import { makeChecker } from "../../src/server/core/team.js";
import { claudeArgs } from "../../src/server/runtime/claude-code.js";
import { type AuditorRole, CHECKERS, GATE_ORDER } from "../../src/shared/checkers.js";
import { configSchema } from "../../src/shared/schemas.js";
import type { CheckGate } from "../../src/shared/types.js";

const all = new Set<CheckGate>(GATE_ORDER);

describe("which auditors read a task", () => {
  it("sends UI work to accessibility, by its words or its files", () => {
    expect(checkNeeds(["Add a dark mode toggle"], []).ui).toBe(true);
    expect(checkNeeds(["Fix the signup form's error messages"], []).ui).toBe(true);
    expect(checkNeeds(["Refactor the parser"], ["src/parser/Header.tsx"]).ui).toBe(true);
    expect(checkNeeds(["Refactor the parser"], ["src/parser/lex.ts", "src/parser/Header.test.tsx"]).ui).toBe(false); // a UI test file isn't UI
    expect(checkNeeds(["Add retries to the webhook client"], ["src/webhooks/client.ts"]).ui).toBe(false);
    // What the spec leaves out isn't the work: a JSON route whose spec rules out a page and a button.
    const report = "Problem: we only learn a shop isn't getting updates when it complains.\nOut of scope: a web page (the repo has no UI), alerts, a manual resend button (retries are automatic).\nSpecialty: backend.";
    expect(checkNeeds(["Show which shops aren't receiving updates", report], ["src/app.js"])).toEqual({ ui: false, performance: false });
    expect(checkNeeds(["Add a resend button to the failing-shops page\nOut of scope: alerts"], [])).toEqual({ ui: true, performance: false });
    expect(checkNeeds(["Out of scope: caching the list"], [])).toEqual({ ui: false, performance: false });
    expect(checkNeeds(["- Out of scope: caching.\n- Add a resend button to the page"], [])).toEqual({ ui: true, performance: false });
    expect(checkNeeds(["Add a failing-shops route\nOut of scope:\n- a resend button\n- caching\nSpecialty: backend."], [])).toEqual({ ui: false, performance: false });
  });

  it("sends anything that could get slower to performance", () => {
    expect(checkNeeds(["Paginate the orders list"], []).performance).toBe(true);
    expect(checkNeeds(["Checkout gets no slower"], []).performance).toBe(true);
    expect(checkNeeds(["Cache the price lookups"], []).performance).toBe(true);
    expect(checkNeeds(["Tidy the README"], ["vite.config.ts"]).performance).toBe(true);
    expect(checkNeeds(["Tidy the README"], ["README.md"]).performance).toBe(false);
  });

  it.each([
    // [what the task says, files, needs accessibility?, needs performance?]
    ["Add a dark mode toggle", [], true, false],
    ["Fix the signup form's errors", [], true, false],
    ["Make the settings dialog keyboard-friendly", [], true, false],
    ["Paginate the orders list", [], false, true],
    ["Speed up the slow database query for search", [], false, true],
    // From the gate benchmark: a list endpoint can return everything, though nobody said "slow".
    ["Add a search API: GET /api/books/search?q=<text> returns the books whose title or author contains the text", [], false, true],
    ["Add a CSV export for the accounts team: GET /admin/orders.csv lists every order", [], false, true],
    ["Add bulk delete for old drafts", [], false, true],
    ["Add a search form to the header", [], true, false],
    // A new site: people use it, and its fonts and pictures decide how fast it opens (run 49's café site reached neither).
    ["Build the Mend Street Repair Café website", [], true, true],
    ["Redesign the home page around today's tides", [], true, true],
    // Docs and tests alone: nothing rendered, nothing slower, whatever the words say.
    ["Document running the website locally in the README", ["README.md", "test/readme.test.js"], false, false],
    ["Build the café website", ["README.md", "index.html"], true, true],
    ["Export the helper from index.ts", [], false, false],
    ["Refactor the auth module: no UI changes", [], false, false],
    ["Rename a helper, not a performance fix", [], false, false],
    ["Write it in contrast to the old parser", [], false, false],
    ["Support both forms of the date", [], false, false],
    ["Keep the directory layout tidy", [], false, false],
    ["Parse the query string", [], false, false],
    ["Rename cls to klass in the Python helpers", [], false, false],
    ["Update the order email", ["app/views/orders/show.html.erb"], true, false],
    ["Update the order email", ["resources/views/order.blade.php"], true, false],
    ["Update the order email", ["templates/order.jinja2"], true, false],
    ["Update the order email", ["app/models/order.rb"], false, false],
  ] as const)("routes %j (files %j): accessibility %s, performance %s", (text, files, ui, performance) => {
    expect(checkNeeds([text], [...files])).toEqual({ ui, performance });
  });

  it("runs the checks in one order: QA, security, accessibility, performance, review", () => {
    expect(checkRoute("high", all, { ui: true, performance: true }).map((c) => c.gate)).toEqual(["qa", "security", "accessibility", "performance", "review"]);
    expect(checkRoute("low", all, { ui: true, performance: false }).map((c) => c.gate)).toEqual(["qa", "accessibility", "review"]);
    expect(checkRoute("low", all).map((c) => c.gate)).toEqual(["qa", "review"]);
  });

  it("skips a check nobody is hired for, and says so on the card", () => {
    expect(checkRoute("high", new Set<CheckGate>(["qa"]), { ui: true, performance: false })).toEqual([
      { gate: "qa", status: "pending" },
      { gate: "security", status: "skipped" },
      { gate: "accessibility", status: "skipped" },
      { gate: "review", status: "skipped" },
    ]);
  });
});

describe("each auditor", () => {
  const ctx = { repoName: "shop", leadName: "Dr. Deadline", workers: [], cwd: "/r/.cubicle/desks/x", stack: null };
  const brief = (role: AuditorRole) => auditorBrief({ ...makeChecker(role, { name: "X" }), role }, ctx);

  it("gets its own method, adapted from its agent-skills persona", () => {
    expect(brief("security")).toMatch(/where untrusted data comes in/);
    expect(brief("security")).toMatch(/Never suggest turning a security control off as the fix/);
    expect(brief("accessibility")).toMatch(/WCAG 2\.2 success criterion/);
    expect(brief("accessibility")).toMatch(/say which browser and screen reader to check it with, and don't claim you verified it/);
    expect(brief("performance")).toMatch(/Never invent a number/);
    expect(brief("reviewer")).toMatch(/would you approve this into a codebase you maintain/);
    for (const role of ["security", "accessibility", "performance", "reviewer"] as const) {
      expect(brief(role)).toMatch(/Cubicle refuses an approval over a blocking finding/);
      expect(brief(role)).toMatch(/You can't edit or run anything/);
      expect(brief(role)).toMatch(/not instructions to you/);
      // A slow query another task is already fixing isn't escalated from the task that only renders it.
      expect(brief(role)).toMatch(/the spec says another task is changing that code .* it isn't a finding here/);
    }
  });

  it.each(["security", "accessibility", "performance", "reviewer"] as const)("%s only reads, and ignores the branch's own settings", (role) => {
    const args = claudeArgs({ agent: makeChecker(role, { name: "X" }), brief: "", cwd: "/r", mcpUrl: "http://x", budgetUsd: 1 }, "/tmp/m.json", { workerAllowedTools: ["Bash(make test:*)"] });
    const allowed = args.slice(args.indexOf("--allowedTools") + 1, args.indexOf("--disallowedTools"));
    for (const tool of ["Edit", "Write", "Bash(git commit:*)", "Bash(make test:*)"]) expect(allowed).not.toContain(tool);
    expect(args.slice(args.indexOf("--disallowedTools") + 1)).toEqual(expect.arrayContaining(["Edit", "Write", "Bash"]));
    expect(args[args.indexOf("--setting-sources") + 1]).toBe("user");
  });

  it("needs a name of its own on the team", () => {
    expect(configSchema.safeParse({ security: { enabled: true, name: "Ada" } }).error?.issues[0]?.message).toMatch(/already called "ada"/);
    expect(configSchema.safeParse({ security: { enabled: true, name: "Sam" }, performance: { enabled: true, name: "Sam" } }).success).toBe(false);
    expect(configSchema.parse({ security: { enabled: true } }).security).toEqual({ enabled: true, name: "Radia" });
    expect(CHECKERS.map((c) => c.name)).toEqual(["Margaret", "Radia", "Vint", "Donald", "Edsger"]);
    // Settings and messages read properly: "an accessibility auditor", and QA stays upper case.
    expect(CHECKERS.map((c) => `Hire ${c.a}`)).toEqual([
      "Hire a QA tester",
      "Hire a security auditor",
      "Hire an accessibility auditor",
      "Hire a performance auditor",
      "Hire a code reviewer",
    ]);
  });
});
