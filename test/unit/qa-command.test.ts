import { describe, expect, it } from "vitest";
import { qaBrief } from "../../src/server/core/prompts.js";
import { detectStack, qaCommand } from "../../src/server/core/stack.js";
import type { ProjectStack, Task } from "../../src/shared/types.js";

const stack = (over: Partial<ProjectStack>): ProjectStack => ({ languages: [], frameworks: [], packageManager: null, test: null, build: null, lint: null, typecheck: null, ...over });

describe("qaCommand", () => {
  it("returns a configured command unchanged, even when the stack has a build", () => {
    const r = qaCommand("  make check  ", stack({ test: "npm test", build: "npm run build" }));
    expect(r).toEqual({ command: "  make check  ", builtFirst: null });
  });

  it("builds first when nothing is configured and the stack has build and test", () => {
    const r = qaCommand(null, stack({ test: "npm test", build: "npm run build" }));
    expect(r).toEqual({ command: "npm run build && npm test", builtFirst: { build: "npm run build", test: "npm test" } });
  });

  it("treats an empty or whitespace command as not set", () => {
    const s = stack({ test: "npm test", build: "npm run build" });
    expect(qaCommand("", s).command).toBe("npm run build && npm test");
    expect(qaCommand("   ", s).command).toBe("npm run build && npm test");
  });

  it("runs the test alone when there is no build", () => {
    expect(qaCommand(undefined, stack({ test: "pytest" }))).toEqual({ command: "pytest", builtFirst: null });
  });

  it("returns null when there is no test, or no stack", () => {
    expect(qaCommand(null, stack({ build: "npm run build" }))).toEqual({ command: null, builtFirst: null });
    expect(qaCommand(null, null)).toEqual({ command: null, builtFirst: null });
    expect(qaCommand(null, undefined)).toEqual({ command: null, builtFirst: null });
  });

  it("uses pnpm and yarn wording from detection", () => {
    const pkg = JSON.stringify({ scripts: { test: "vitest", build: "vite build" } });
    expect(qaCommand(null, detectStack({ "package.json": pkg, "pnpm-lock.yaml": "" })).command).toBe("pnpm build && pnpm test");
    expect(qaCommand(null, detectStack({ "package.json": pkg, "yarn.lock": "" })).command).toBe("yarn build && yarn test");
  });

  it("doesn't build Go and Rust first: their test commands compile", () => {
    // go test and cargo test compile what they test, so nothing is built first.
    expect(qaCommand(null, detectStack({ "go.mod": "module x" }))).toEqual({ command: "go test ./...", builtFirst: null });
    expect(qaCommand(null, detectStack({ "Cargo.toml": "" }))).toEqual({ command: "cargo test", builtFirst: null });
  });
});

describe("qaBrief with a build first", () => {
  const task = { id: "task_1", title: "T", branch: "feat/t", description: "d" } as Task;
  it("names both commands", () => {
    const text = qaBrief(task, "npm run build && npm test", { build: "npm run build", test: "npm test" });
    expect(text).toContain("Cubicle builds first (`npm run build`), then runs `npm test`");
  });
  it("keeps the plain line when nothing was added", () => {
    expect(qaBrief(task, "npm test")).toContain("Cubicle will check your work by running: npm test");
  });
});
