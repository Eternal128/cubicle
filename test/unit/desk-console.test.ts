import { describe, expect, it } from "vitest";
import type { ConsoleRun } from "../../src/web/data/client.js";
import { pollDelay, stillRunning } from "../../src/web/panels/DeskConsole.js";

describe("the desk console", () => {
  const run = (id: string, done: boolean): ConsoleRun => ({ id, command: id, cwd: "/", done, exitCode: done ? 0 : null });

  it("picks up the newest command still running", () => {
    expect(stillRunning([run("a", false), run("b", false), run("c", true)])?.id).toBe("b");
    expect(stillRunning([run("a", true)])).toBeUndefined();
    expect(stillRunning(null)).toBeUndefined(); // Cubicle didn't answer
  });

  it("waits longer after each missed answer, up to a limit", () => {
    expect([0, 1, 2, 3, 4, 50].map(pollDelay)).toEqual([400, 800, 1600, 3200, 5000, 5000]);
  });
});
