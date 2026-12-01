// The desk console with real processes (no network, no Claude Code).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Consoles } from "../../src/server/console.js";

const consoles = new Consoles();
afterEach(() => consoles.stopAll());

async function finish(id: string) {
  for (let i = 0; i < 200; i++) {
    const chunk = consoles.read(id, 0);
    if (chunk.done) return chunk;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("didn't finish");
}

describe.skipIf(process.platform === "win32")("the desk console", () => {
  it("runs a command in the desk and reports output and exit code", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cubicle-console-"));
    const run = consoles.start("ada", "pwd; echo oops 1>&2; exit 3", dir);
    const result = await finish(run.id);
    expect(result.lines[0]).toMatch(/cubicle-console-/);
    expect(result.lines).toContain("oops");
    expect(result.exitCode).toBe(3);
    expect(consoles.list("ada").find((r) => r.id === run.id)).toMatchObject({ done: true, exitCode: 3 });
  });

  it("stops a long command, and everything it started", async () => {
    const run = consoles.start("ada", "sleep 30 & sleep 30; echo never", tmpdir());
    consoles.stop(run.id);
    const result = await finish(run.id);
    expect(result.lines).not.toContain("never");
  });

  it("doesn't hand your shell's secrets to commands run in a desk (it holds agent-written code)", async () => {
    process.env.CUBICLE_TEST_API_TOKEN = "hunter2";
    try {
      const run = consoles.start("ada", 'echo "[$CUBICLE_TEST_API_TOKEN]" "$PATH"', mkdtempSync(join(tmpdir(), "cubicle-console-")));
      const result = await finish(run.id);
      expect(result.lines[0]).toMatch(/^\[\] \S+/); // no secret, but PATH is there
    } finally {
      delete process.env.CUBICLE_TEST_API_TOKEN;
    }
  });

  it("limits how many run at once per agent", () => {
    for (let i = 0; i < 3; i++) consoles.start("linus", "sleep 5", tmpdir());
    expect(() => consoles.start("linus", "sleep 5", tmpdir())).toThrow(/already running/);
  });
});
