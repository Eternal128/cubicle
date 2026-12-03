import { describe, expect, it } from "vitest";
import { briefFor } from "../../src/server/core/prompts.js";
import { configFor, currentSettings } from "../../src/server/core/settings.js";
import { DEMO_STACK, detectStack, stackSummary } from "../../src/server/core/stack.js";
import { initialState } from "../../src/server/core/team.js";
import { claudeArgs, mcpConfig } from "../../src/server/runtime/claude-code.js";
import { configSchema, SECRET_MASK } from "../../src/shared/schemas.js";
import { allowRulesFor } from "../../src/shared/stack.js";

describe("detecting the project's stack", () => {
  it("reads a TypeScript web app's package.json and lockfile", () => {
    const stack = detectStack({
      "package.json": JSON.stringify({
        scripts: { test: "vitest run", build: "vite build", lint: "eslint .", typecheck: "tsc" },
        dependencies: { react: "19", next: "15" },
        devDependencies: { typescript: "5", vitest: "3", tailwindcss: "4" },
      }),
      "pnpm-lock.yaml": "",
      "tsconfig.json": "{}",
    });
    expect(stack).toEqual({
      languages: ["TypeScript", "JavaScript"],
      frameworks: ["Next.js", "React", "Tailwind CSS", "Vitest"],
      packageManager: "pnpm",
      test: "pnpm test",
      build: "pnpm build",
      lint: "pnpm lint",
      typecheck: "pnpm typecheck",
    });
  });

  it("ignores npm's placeholder test script", () => {
    expect(detectStack({ "package.json": JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }) }).test).toBeNull();
  });

  it("knows Python, Go, Rust and a Makefile", () => {
    expect(detectStack({ "pyproject.toml": "[project]\ndependencies = ['fastapi']\n[tool.pytest]\n[tool.ruff]" })).toMatchObject({
      languages: ["Python"],
      frameworks: ["FastAPI", "pytest"],
      test: "pytest",
      lint: "ruff check .",
    });
    expect(detectStack({ "go.mod": "module x" })).toMatchObject({ languages: ["Go"], test: "go test ./..." });
    expect(detectStack({ "Cargo.toml": "[package]" }).test).toBe("cargo test");
    expect(detectStack({ Makefile: "build:\n\tcc\ntest:\n\t./run" }).test).toBe("make test");
    expect(detectStack({})).toMatchObject({ languages: [], test: null });
  });

  it("sums it up for the agents and offers permission rules", () => {
    expect(stackSummary(DEMO_STACK)).toBe(
      "Written in TypeScript and JavaScript with React, Vite, Vitest. Commands: test: `npm test`, typecheck: `npm run typecheck`, build: `npm run build`.",
    );
    expect(stackSummary(detectStack({}))).toBeNull();
    expect(allowRulesFor(DEMO_STACK)).toEqual(["Bash(npm test:*)", "Bash(npm run typecheck:*)", "Bash(npm run build:*)"]);
    const state = initialState("acme", 1, false);
    const brief = briefFor(state.agents[1]!, { repoName: "acme", leadName: "Dr. Deadline", workers: state.agents.slice(1), cwd: "/r", stack: DEMO_STACK });
    expect(brief).toContain("About the project: Written in TypeScript");
  });
});

describe("extra MCP servers and environment variables", () => {
  const config = configSchema.parse({
    mcpServers: {
      postgres: { command: "npx", args: ["-y", "pg-mcp"], env: { PGPASSWORD: "secret" } },
      docs: { url: "https://mcp.example.com/mcp", headers: { Authorization: "Bearer t" }, for: ["lead", "worker"] },
    },
    env: { STRIPE_TEST_KEY: "sk_test_1" },
  });

  it("gives each role only its servers, and allows their tools", () => {
    const state = initialState("acme", 1, false);
    const lead = state.agents[0]!;
    const ada = state.agents[1]!;
    const forLead = JSON.parse(mcpConfig({ agent: lead, mcpUrl: "http://x/mcp/lead", mcpToken: "t" }, config.mcpServers)).mcpServers;
    expect(Object.keys(forLead).sort()).toEqual(["cubicle", "docs"]);
    const forAda = JSON.parse(mcpConfig({ agent: ada, mcpUrl: "http://x/mcp/ada", mcpToken: "t" }, config.mcpServers)).mcpServers;
    expect(forAda.postgres).toEqual({ type: "stdio", command: "npx", args: ["-y", "pg-mcp"], env: { PGPASSWORD: "secret" } });
    const args = claudeArgs({ agent: ada, brief: "", cwd: "/r", mcpUrl: "", budgetUsd: 1 }, "/tmp/m.json", { mcpServers: config.mcpServers });
    expect(args).toContain("mcp__postgres");
    expect(args).toContain("mcp__docs");
    expect(claudeArgs({ agent: lead, brief: "", cwd: "/r", mcpUrl: "", budgetUsd: 1 }, "/tmp/m.json", { mcpServers: config.mcpServers })).not.toContain("mcp__postgres");
  });

  it("refuses reserved names and variables", () => {
    expect(configSchema.safeParse({ mcpServers: { cubicle: { url: "https://x.dev" } } }).success).toBe(false);
    expect(configSchema.safeParse({ env: { PATH: "/tmp" } }).success).toBe(false);
    expect(configSchema.safeParse({ env: { "1BAD": "x" } }).success).toBe(false);
  });

  it("never sends secrets to the browser, and keeps them when saved back masked", () => {
    const state = initialState("acme", 1, false);
    const form = currentSettings(state.agents, config);
    expect(form.env).toEqual({ STRIPE_TEST_KEY: SECRET_MASK });
    expect(form.mcpServers.postgres).toMatchObject({ env: { PGPASSWORD: SECRET_MASK } });
    expect(JSON.stringify(form)).not.toContain("sk_test_1");

    const saved = configFor({ ...form, env: { ...form.env, NEW_ONE: "x" } }, config);
    expect(saved.env).toEqual({ STRIPE_TEST_KEY: "sk_test_1", NEW_ONE: "x" });
    expect(saved.mcpServers.postgres).toMatchObject({ env: { PGPASSWORD: "secret" } });
    expect(saved.mcpServers.docs).toMatchObject({ headers: { Authorization: "Bearer t" } });
    // Leaving a variable out keeps it; removing one is asked for by name.
    expect(configFor({ ...form, env: {} }, config).env).toEqual({ STRIPE_TEST_KEY: "sk_test_1" });
    expect(configFor({ ...form, env: {}, clearEnv: ["STRIPE_TEST_KEY"] }, config).env).toEqual({});
  });
});
