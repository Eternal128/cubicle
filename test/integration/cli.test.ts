// Runs the real `cubicle` command, in demo mode (no Claude Code, no network),
// to prove one command opens the office with the team already on the request.
import { type ChildProcess, spawn } from "node:child_process";
import { afterEach, expect, it } from "vitest";
import { LEAD_NAME } from "../../src/shared/names.js";
import type { TeamState } from "../../src/shared/types.js";

let child: ChildProcess | null = null;

afterEach(() => {
  child?.kill("SIGTERM");
  child = null;
});

/** Starts the CLI and resolves with everything it printed once the office is up. */
function startCli(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    child = spawn(process.execPath, ["--import", "tsx", "src/server/cli.ts", ...args], { env: { ...process.env, CUBICLE_DEMO_STEP_MS: "1" } });
    let out = "";
    child.stdout!.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      if (out.includes("Press Ctrl+C to stop.")) resolve(out);
    });
    child.stderr!.on("data", (chunk: Buffer) => (out += chunk.toString()));
    child.on("exit", (code) => reject(new Error(`cubicle exited with ${code}:\n${out}`)));
  });
}

it('`cubicle "a request"` opens the office with the team already on it', async () => {
  const out = await startCli(["--demo", "--no-open", "--port", "0", "Add a dark mode toggle"]);
  expect(out).toContain(`Asked ${LEAD_NAME}: "Add a dark mode toggle". The team is on it`);
  const url = /Office: (http:\/\/localhost:\d+)/.exec(out)![1];

  const state = (await (await fetch(`${url}/api/state`)).json()) as TeamState;
  expect(state.running).toBe(true);
  expect(state.messages[0]).toMatchObject({ from: "human", to: "lead", text: "Add a dark mode toggle" });
}, 30_000);

it("refuses a mistyped command instead of starting a team on it", async () => {
  await expect(startCli(["--demo", "--no-open", "--port", "0", "doctr"])).rejects.toThrow(/Unknown command "doctr"/);
}, 30_000);
