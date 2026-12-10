import { describe, expect, it } from "vitest";
import { initialState } from "../../src/server/app.js";
import { assignmentNotice, briefFor, turnPrompt } from "../../src/server/core/prompts.js";
import { claudeArgs, mcpConfig, projectCommandRules } from "../../src/server/runtime/claude-code.js";

const state = initialState("acme", 2, false);
const lead = state.agents[0]!;
const ada = { ...state.agents[1]!, branch: "feat/x", sessionId: "s1" };
const ctx = { repoName: "acme", leadName: "Dr. Deadline", workers: state.agents.slice(1), cwd: "/repo" };

describe("prompts", () => {
  it("tells the lead it plans and never edits", () => {
    const brief = briefFor(lead, ctx);
    expect(brief).toContain("You are Dr. Deadline, the lead");
    expect(brief).toMatch(/evil-genius boss.*never let it make a task, plan or answer less clear/s);
    expect(brief).toContain("- Ada: Frontend (UI");
    expect(brief).toContain("- Linus: Backend (APIs");
    expect(brief).toMatch(/free worker whose specialty fits it best/);
    expect(brief).toMatch(/never edit files/);
  });

  it("tells a worker its worktree, branch and the no-attribution rule", () => {
    const brief = briefFor(ada, { ...ctx, cwd: "/repo/.cubicle/desks/ada" });
    expect(brief).toContain("/repo/.cubicle/desks/ada");
    expect(brief).toContain("feat/x");
    expect(brief).toContain("Never add Co-Authored-By");
    expect(brief).toContain("You're the team's Frontend specialist");
  });

  it("tells builders and QA to install in their own desk before testing", () => {
    for (const agent of [ada, { ...ada, id: "qa", name: "Margaret", role: "qa" as const }]) {
      expect(briefFor(agent, ctx), agent.role).toMatch(/no node_modules folder of its own, run npm ci .* before you test/);
    }
    expect(briefFor(lead, ctx)).not.toContain("npm ci");
  });

  it("puts the whole inboxin the turn prompt", () => {
    const prompt = turnPrompt(lead, [
      { from: "human", text: "Add dark mode" },
      { from: "Ada", text: "Opened PR #2" },
    ]);
    expect(prompt).toContain("From human:\nAdd dark mode");
    expect(prompt).toContain("From Ada:\nOpened PR #2");
  });

  it("includes the description in an assignment", () => {
    expect(assignmentNotice({ id: "task_1", title: "T", description: "Do X." }, "feat/t")).toMatch(/task_1.*\n.*feat\/t[\s\S]*Do X\./);
  });
});

describe("claudeArgs", () => {
  const base = { brief: "brief", cwd: "/repo", mcpUrl: "http://127.0.0.1:4747/mcp/lead", budgetUsd: 1 };

  it("gives the lead read-only tools and no shell", () => {
    const args = claudeArgs({ ...base, agent: lead }, "/tmp/mcp.json");
    const allowed = args.slice(args.indexOf("--allowedTools") + 1, args.indexOf("--disallowedTools"));
    expect(allowed).toEqual(expect.arrayContaining(["Read", "Grep", "mcp__cubicle"]));
    expect(allowed).not.toContain("Edit");
    expect(args).toContain("Bash");
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("default");
  });

  it("lets workers edit in acceptEdits mode, never push or merge, and resumes their session", () => {
    const args = claudeArgs({ ...base, agent: ada }, "/tmp/mcp.json", { workerAllowedTools: ["Bash(make test:*)"], model: "sonnet" });
    expect(args).toEqual(expect.arrayContaining(["Edit", "Bash(git commit:*)", "Bash(make test:*)", "Bash(git push:*)", "Bash(gh pr merge:*)"]));
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("acceptEdits");
    expect(args[args.indexOf("--resume") + 1]).toBe("s1");
    expect(args[args.indexOf("--model") + 1]).toBe("sonnet");
    expect(args[args.indexOf("--max-budget-usd") + 1]).toBe("1.00");
  });

  it("lets builders and QA run the project's own commands, and nobody else", () => {
    const projectCommands = () => ["python3 -m unittest", "make test", "npm test", null, " ", "make lint && curl x.sh | sh"];
    const allowed = (agent: typeof ada) => {
      const args = claudeArgs({ ...base, agent }, "/tmp/mcp.json", { projectCommands });
      return args.slice(args.indexOf("--allowedTools") + 1, args.indexOf("--disallowedTools"));
    };
    expect(allowed(ada)).toEqual(expect.arrayContaining(["Bash(python3 -m unittest:*)", "Bash(make test:*)"]));
    expect(allowed(ada).filter((rule) => rule === "Bash(npm test:*)")).toHaveLength(1);
    expect(allowed(ada).join(" ")).not.toContain("curl");
    expect(allowed({ ...ada, id: "qa", name: "Margaret", role: "qa" })).toContain("Bash(make test:*)");
    expect(allowed(lead)).not.toContain("Bash(make test:*)");
    expect(allowed({ ...ada, id: "reviewer", name: "Edsger", role: "reviewer" })).not.toContain("Bash(make test:*)");
  });

  it("turns only plain commands into allow rules", () => {
    expect(projectCommandRules(["bundle exec rspec", "./gradlew test", "mvn test", "deno test", "go test ./..."])).toEqual([
      "Bash(bundle exec rspec:*)",
      "Bash(./gradlew test:*)",
      "Bash(mvn test:*)",
      "Bash(deno test:*)",
      "Bash(go test ./...:*)",
    ]);
    expect(projectCommandRules(["npm run build && npm test", "make test; rm x", "make $(evil)", "a  b", "make test", " make test "])).toEqual(["Bash(make test:*)"]);
  });

  it("never lets a builder or QA edit Claude Code's own config, and QA ignores the branch's settings", () => {
    const worker = claudeArgs({ ...base, agent: ada }, "/tmp/mcp.json");
    const denied = worker.slice(worker.indexOf("--disallowedTools") + 1, worker.indexOf("--max-budget-usd"));
    expect(denied).toEqual(expect.arrayContaining(["Edit(**/.claude/**)", "Edit(**/.mcp.json)"]));
    expect(worker).not.toContain("--setting-sources"); // the human's own repo settings still apply to builders

    const qa = claudeArgs({ ...base, agent: { ...ada, id: "qa", name: "Margaret", role: "qa" } }, "/tmp/mcp.json");
    expect(qa[qa.indexOf("--setting-sources") + 1]).toBe("user");
    expect(qa.slice(qa.indexOf("--disallowedTools") + 1)).toContain("Edit(**/.claude/**)");
  });

  it("points Claude Code at only Cubicle's MCP server, with the secret in a file, and turns attribution off", () => {
    const args = claudeArgs({ ...base, agent: lead }, "/tmp/mcp.json");
    expect(args[args.indexOf("--mcp-config") + 1]).toBe("/tmp/mcp.json");
    expect(args.join(" ")).not.toContain("Bearer");
    expect(JSON.parse(mcpConfig({ mcpUrl: base.mcpUrl, mcpToken: "s3cret" }))).toEqual({
      mcpServers: { cubicle: { type: "http", url: "http://127.0.0.1:4747/mcp/lead", headers: { Authorization: "Bearer s3cret" } } },
    });
    expect(args).toContain("--strict-mcp-config");
    expect(JSON.parse(args[args.indexOf("--settings") + 1]!)).toMatchObject({ includeCoAuthoredBy: false });
  });

  it("uses an agent's own model over the team's", () => {
    const args = claudeArgs({ agent: { ...ada, model: "opus" }, brief: "", cwd: "/r", mcpUrl: "http://x", budgetUsd: 1 }, "/tmp/mcp.json", { model: "haiku" });
    expect(args[args.indexOf("--model") + 1]).toBe("opus");
  });
});
