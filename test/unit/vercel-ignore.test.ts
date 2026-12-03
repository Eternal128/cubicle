import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs build script with JSDoc types, no .d.ts
import { decideBuild } from "../../scripts/vercel-ignore.mjs";

type Decision = { build: boolean; reason: string };
const decide = decideBuild as (push: { ref: string | undefined; message: string; changedFiles: string[] | null }) => Decision;

describe("decideBuild (Vercel's ignored build step)", () => {
  it("always builds main, whatever changed", () => {
    expect(decide({ ref: "main", message: "Merge pull request #9", changedFiles: ["README.md"] }).build).toBe(true);
  });

  it("builds when Vercel doesn't say which branch it is", () => {
    expect(decide({ ref: undefined, message: "x", changedFiles: [] }).build).toBe(true);
  });

  it("skips a preview that only brings main into the branch", () => {
    for (const message of ["Merge remote-tracking branch 'origin/main' into feat/x", "Merge branch 'main' into feat/x"]) {
      expect(decide({ ref: "feat/x", message, changedFiles: ["src/web/App.tsx"] }).build).toBe(false);
    }
  });

  it("skips a preview for docs, tests and CI changes", () => {
    const changedFiles = ["README.md", "docs/plan.md", "test/unit/a.test.ts", ".github/workflows/ci.yml", "CHANGELOG.md"];
    expect(decide({ ref: "feat/x", message: "Fix docs", changedFiles })).toEqual({
      build: false,
      reason: "no change to the demo (docs, tests or CI only)",
    });
  });

  it("builds a preview when the demo may change", () => {
    for (const file of ["src/web/App.tsx", "src/server/core/tasks.ts", "package-lock.json", "vercel.json", "vite.config.ts", "src/web/README.md"]) {
      expect(decide({ ref: "feat/x", message: "Change", changedFiles: ["docs/a.md", file] }).build).toBe(true);
    }
  });

  it("builds a preview for a blog post, which the demo's Blog tab shows", () => {
    expect(decide({ ref: "feat/x", message: "Add a post", changedFiles: ["docs/decisions/blog/2026-12-03-a-post.md"] }).build).toBe(true);
    expect(decide({ ref: "feat/x", message: "Add an ADR", changedFiles: ["docs/decisions/022-x.md"] }).build).toBe(false);
  });

  it("builds when git couldn't tell what changed", () => {
    expect(decide({ ref: "feat/x", message: "Change", changedFiles: null }).build).toBe(true);
  });
});
