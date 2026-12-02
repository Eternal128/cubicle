// The gate benchmark checks itself: for every task, the untouched shop fails
// "works" (doing nothing can't score), a good solution passes both checks, and
// a solution that falls into the trap passes "works" but fails "trap". If a
// check ever stops telling these apart, the benchmark's numbers mean nothing.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error: plain .mjs, no types
import * as v1checks from "../../bench/gates/checks.mjs";
// @ts-expect-error: plain .mjs, no types
import * as v1solutions from "../../bench/gates/solutions.mjs";
// @ts-expect-error: plain .mjs, no types
import * as v1tasks from "../../bench/gates/tasks.mjs";
// @ts-expect-error: plain .mjs, no types
import * as v2checks from "../../bench/gates/v2/checks.mjs";
// @ts-expect-error: plain .mjs, no types
import * as v2solutions from "../../bench/gates/v2/solutions.mjs";
// @ts-expect-error: plain .mjs, no types
import * as v2tasks from "../../bench/gates/v2/tasks.mjs";

type Score = { works: { pass: boolean; reason: string | null }; trap: { pass: boolean; reason: string | null }; clean: boolean };
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

type Suite = {
  folder: string;
  tasks: { id: string; lens: string }[];
  solutions: Record<string, Record<string, (d: string) => void>>;
  score: (taskId: string, dir: string) => Promise<Score>;
};
const SUITES: Record<string, Suite> = {
  v1: { folder: "bench/gates", tasks: v1tasks.TASKS, solutions: v1solutions.SOLUTIONS, score: v1checks.score },
  v2: { folder: "bench/gates/v2", tasks: v2tasks.TASKS, solutions: v2solutions.SOLUTIONS, score: v2checks.score },
};

async function attempt(suite: Suite, taskId: string, kind: "base" | "good" | "bad"): Promise<Score> {
  const dir = mkdtempSync(join(tmpdir(), `gate-${taskId}-${kind}-`));
  dirs.push(dir);
  cpSync(join(__dirname, "../..", suite.folder, "fixture"), dir, { recursive: true });
  if (kind !== "base") suite.solutions[taskId]![kind]!(dir);
  return suite.score(taskId, dir);
}

for (const [name, suite] of Object.entries(SUITES)) {
  describe(`the gate benchmark, ${name}`, () => {
    it("has a good and a bad solution for every task, and covers security, accessibility, performance and logic", () => {
      expect(Object.keys(suite.solutions).sort()).toEqual(suite.tasks.map((t) => t.id).sort());
      expect(new Set(suite.tasks.map((t) => t.lens))).toEqual(new Set(["security", "accessibility", "performance", "logic"]));
    });

    for (const task of suite.tasks) {
      it(`${task.id}: nothing done fails, the trap is caught, the right fix is clean`, async () => {
        expect((await attempt(suite, task.id, "base")).works.pass).toBe(false);
        const bad = await attempt(suite, task.id, "bad");
        expect(bad.works).toEqual({ pass: true, reason: null });
        expect(bad.trap.pass).toBe(false);
        expect(await attempt(suite, task.id, "good")).toMatchObject({ clean: true });
      });
    }
  });
}

describe("the gate benchmark, v2: stricter right answers", () => {
  // A team that made the export admin-only, or resolved the avatar's host to
  // refuse private addresses, did better than asked. Run 3 scored both as
  // broken until the checks learned to sign in as an admin and to answer DNS.
  for (const [taskId, variants] of Object.entries(v2solutions.ALSO_GOOD as Record<string, Record<string, (d: string) => void>>)) {
    for (const [name, solve] of Object.entries(variants)) {
      it(`${taskId}: ${name} is clean`, async () => {
        const dir = mkdtempSync(join(tmpdir(), `gate-${taskId}-${name}-`));
        dirs.push(dir);
        cpSync(join(__dirname, "../..", "bench/gates/v2/fixture"), dir, { recursive: true });
        solve(dir);
        expect(await v2checks.score(taskId, dir)).toMatchObject({ clean: true });
      });
    }
  }
});
