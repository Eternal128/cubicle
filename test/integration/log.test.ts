// The error log when nobody reads Cubicle's output any more: a real process
// whose stderr pipe is closed, as with `cubicle 2>&1 | tee log` once tee is gone.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

it("logs an error once when its output is gone, not forever", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "cubicle-log-")), "cubicle.log");
  // Once told its output is closed, it logs one error, then gives a loop 200 turns to show itself.
  const script = `
    import { logError, logUnexpected, setLogFile } from ${JSON.stringify(pathToFileURL("src/server/log.ts").href)};
    setLogFile(${JSON.stringify(file)});
    logUnexpected();
    process.once("message", () => {
      logError("GET /x", new Error("the real one"));
      let turns = 0;
      const next = () => (++turns < 200 ? setImmediate(next) : process.exit(0));
      next();
    });
    process.send("ready");
  `;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
  await once(child, "message");
  child.stderr!.destroy();
  await once(child.stderr!, "close");
  child.send("go");
  expect((await once(child, "exit"))[0]).toBe(0);

  const log = readFileSync(file, "utf8");
  expect(log).toContain("the real one");
  expect(log).not.toContain("EPIPE");
}, 30_000);
