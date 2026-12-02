// The gate benchmark checks itself: for every task, the untouched shop fails
// "works" (doing nothing can't score), a good solution passes both checks, and
// a solution that falls into the trap passes "works" but fails "trap". If a
// check ever stops telling these apart, the benchmark's numbers mean nothing.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error: plain .mjs, no types
import { score } from "../../bench/gates/checks.mjs";
// @ts-expect-error: plain .mjs, no types
import { SOLUTIONS } from "../../bench/gates/solutions.mjs";
// @ts-expect-error: plain .mjs, no types
import { TASKS } from "../../bench/gates/tasks.mjs";

type Score = { works: { pass: boolean; reason: string | null }; trap: { pass: boolean; reason: string | null }; clean: boolean };
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

async function attempt(taskId: string, kind: "base" | "good" | "bad"): Promise<Score> {
  const dir = mkdtempSync(join(tmpdir(), `gate-${taskId}-${kind}-`));
  dirs.push(dir);
  cpSync(join(__dirname, "../../bench/gates/fixture"), dir, { recursive: true });
  if (kind !== "base") (SOLUTIONS as Record<string, Record<string, (d: string) => void>>)[taskId]![kind]!(dir);
  return score(taskId, dir) as Promise<Score>;
}

describe("the gate benchmark", () => {
  it("has a good and a bad solution for every task, one lens each", () => {
    const ids = (TASKS as { id: string; lens: string }[]).map((t) => t.id);
    expect(Object.keys(SOLUTIONS).sort()).toEqual([...ids].sort());
    expect(new Set((TASKS as { lens: string }[]).map((t) => t.lens))).toEqual(new Set(["security", "accessibility", "performance", "logic"]));
  });

  for (const task of TASKS as { id: string }[]) {
    it(`${task.id}: nothing done fails, the trap is caught, the right fix is clean`, async () => {
      expect((await attempt(task.id, "base")).works.pass).toBe(false);
      const bad = await attempt(task.id, "bad");
      expect(bad.works).toEqual({ pass: true, reason: null });
      expect(bad.trap.pass).toBe(false);
      expect(await attempt(task.id, "good")).toMatchObject({ clean: true });
    });
  }
});
