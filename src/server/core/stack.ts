// What the project is built with, from its manifest files: languages,
// frameworks, and the commands to test, build and lint it. Agents are told
// this up front, and Settings offers to allow the commands. Pure: it takes the
// files' contents, so it's unit-tested and runs in the browser demo too.

import type { ProjectStack } from "../../shared/types.js";

export type { ProjectStack };
export { allowRulesFor } from "../../shared/stack.js";

/** The files detection looks at (relative to the repo root). */
export const STACK_FILES = [
  "package.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "bun.lock",
  "tsconfig.json",
  "deno.json",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "Gemfile",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "composer.json",
  "Makefile",
] as const;

const JS_FRAMEWORKS: [string, string][] = [
  ["next", "Next.js"],
  ["react", "React"],
  ["vue", "Vue"],
  ["svelte", "Svelte"],
  ["@angular/core", "Angular"],
  ["astro", "Astro"],
  ["express", "Express"],
  ["fastify", "Fastify"],
  ["@nestjs/core", "NestJS"],
  ["vite", "Vite"],
  ["tailwindcss", "Tailwind CSS"],
  ["prisma", "Prisma"],
  ["drizzle-orm", "Drizzle"],
  ["vitest", "Vitest"],
  ["jest", "Jest"],
  ["@playwright/test", "Playwright"],
];

const PY_FRAMEWORKS: [RegExp, string][] = [
  [/\bdjango\b/i, "Django"],
  [/\bflask\b/i, "Flask"],
  [/\bfastapi\b/i, "FastAPI"],
  [/\bpytest\b/i, "pytest"],
];

function json(text: string | undefined): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function detectStack(files: Partial<Record<(typeof STACK_FILES)[number], string>>): ProjectStack {
  const stack: ProjectStack = { languages: [], frameworks: [], packageManager: null, test: null, build: null, lint: null, typecheck: null };
  const lang = (l: string) => !stack.languages.includes(l) && stack.languages.push(l);
  const fw = (f: string) => !stack.frameworks.includes(f) && stack.frameworks.push(f);
  const first = <K extends "test" | "build" | "lint" | "typecheck">(key: K, value: string) => {
    if (!stack[key]) stack[key] = value;
  };

  const pkg = json(files["package.json"]);
  if (pkg) {
    const pm = files["pnpm-lock.yaml"] !== undefined ? "pnpm" : files["yarn.lock"] !== undefined ? "yarn" : files["bun.lockb"] !== undefined || files["bun.lock"] !== undefined ? "bun" : "npm";
    stack.packageManager = pm;
    if (files["tsconfig.json"] !== undefined) lang("TypeScript");
    lang("JavaScript");
    const deps = { ...(pkg.dependencies as object), ...(pkg.devDependencies as object) } as Record<string, unknown>;
    if ("typescript" in deps) lang("TypeScript");
    for (const [dep, name] of JS_FRAMEWORKS) if (dep in deps) fw(name);
    const scripts = (pkg.scripts ?? {}) as Record<string, unknown>;
    const run = (script: string) => (pm === "npm" ? `npm run ${script}` : `${pm} ${script}`);
    if (typeof scripts.test === "string" && !/no test specified/.test(scripts.test)) first("test", pm === "npm" ? "npm test" : `${pm} test`);
    if (typeof scripts.build === "string") first("build", run("build"));
    if (typeof scripts.lint === "string") first("lint", run("lint"));
    if (typeof scripts.typecheck === "string") first("typecheck", run("typecheck"));
  }
  if (files["deno.json"] !== undefined) {
    lang("TypeScript");
    first("test", "deno test");
  }

  const python = `${files["pyproject.toml"] ?? ""}\n${files["requirements.txt"] ?? ""}`;
  if (files["pyproject.toml"] !== undefined || files["requirements.txt"] !== undefined) {
    lang("Python");
    for (const [re, name] of PY_FRAMEWORKS) if (re.test(python)) fw(name);
    if (/\bpytest\b/i.test(python)) first("test", "pytest");
    if (/\bruff\b/i.test(python)) first("lint", "ruff check .");
    if (/\bmypy\b/i.test(python)) first("typecheck", "mypy .");
  }
  if (files["go.mod"] !== undefined) {
    lang("Go");
    first("test", "go test ./...");
    first("build", "go build ./...");
  }
  if (files["Cargo.toml"] !== undefined) {
    lang("Rust");
    first("test", "cargo test");
    first("build", "cargo build");
  }
  if (files.Gemfile !== undefined) {
    lang("Ruby");
    if (/\brails\b/.test(files.Gemfile)) fw("Rails");
    if (/\brspec\b/.test(files.Gemfile)) first("test", "bundle exec rspec");
  }
  if (files["pom.xml"] !== undefined) {
    lang("Java");
    first("test", "mvn test");
  }
  if (files["build.gradle"] !== undefined || files["build.gradle.kts"] !== undefined) {
    lang(files["build.gradle.kts"] !== undefined ? "Kotlin" : "Java");
    first("test", "./gradlew test");
  }
  if (files["composer.json"] !== undefined) {
    lang("PHP");
    if (/laravel/.test(files["composer.json"])) fw("Laravel");
  }
  if (files.Makefile && /^test:/m.test(files.Makefile)) first("test", "make test");
  return stack;
}

/** One line for an agent's brief. */
export function stackSummary(stack: ProjectStack | null | undefined): string | null {
  if (!stack || (stack.languages.length === 0 && !stack.test)) return null;
  const parts = [
    stack.languages.length > 0 ? `Written in ${stack.languages.join(" and ")}` : null,
    stack.frameworks.length > 0 ? `with ${stack.frameworks.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join(" ");
  const commands = (["test", "typecheck", "lint", "build"] as const).flatMap((k) => (stack[k] ? [`${k}: \`${stack[k]}\``] : []));
  return [parts ? `${parts}.` : null, commands.length > 0 ? `Commands: ${commands.join(", ")}.` : null].filter(Boolean).join(" ");
}

/** The command Cubicle runs for QA, and whether it added the build in front. */
export interface QaCommand {
  command: string | null;
  builtFirst: { build: string; test: string } | null;
}

/**
 * A configured command is used as it is. Otherwise the detected test, with the
 * detected build in front: a fresh desk has nothing built, and tests that need
 * a build would always fail there.
 */
export function qaCommand(configured: string | null | undefined, stack: ProjectStack | null | undefined): QaCommand {
  if (configured?.trim()) return { command: configured, builtFirst: null };
  const test = stack?.test ?? null;
  if (!test) return { command: null, builtFirst: null };
  const build = stack?.build ?? null;
  // `go test` and `cargo test` compile what they test: building first would only add time.
  if (!build || /^(go test|cargo test)\b/.test(test.trim())) return { command: test, builtFirst: null };
  return { command: `${build} && ${test}`, builtFirst: { build, test } };
}

/** The demo repo's stack. */
export const DEMO_STACK: ProjectStack = {
  languages: ["TypeScript", "JavaScript"],
  frameworks: ["React", "Vite", "Vitest"],
  packageManager: "npm",
  test: "npm test",
  build: "npm run build",
  lint: null,
  typecheck: "npm run typecheck",
};
