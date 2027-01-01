// One office per repo: a second Cubicle on the same repo stops at start
// instead of running the team twice. A temp git repo and the fake `claude`.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.js";
import { lockOffice, processStart } from "../../src/server/office-lock.js";
import { configSchema } from "../../src/shared/schemas.js";

const FAKE = fileURLToPath(new URL("../fixtures/fake-claude.mjs", import.meta.url));
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-lock-")));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  writeFileSync(join(dir, "README.md"), "# test\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "First commit");
  return dir;
}

const open = (dir: string) =>
  createApp({ config: configSchema.parse({ workers: 1 }), repoDir: dir, demo: false, port: 0, webRoot: null, claudeCommand: FAKE, prSyncMs: 60_000 });

describe.skipIf(process.platform === "win32")("one office per repo", () => {
  it("refuses a second office on the same repo until the first closes", async () => {
    const dir = repo();
    const first = await open(dir);
    try {
      await expect(open(dir)).rejects.toThrow(`Cubicle is already running for this repo (process ${process.pid}). Use that office, or stop it first`);
      expect(first.store.running).toBe(false); // the refused start touched nothing
    } finally {
      await first.close();
    }
    expect(existsSync(join(dir, ".cubicle", "office.lock"))).toBe(false);
    const again = await open(dir);
    await again.close();
  });

  it("lets offices on different repos run side by side", async () => {
    const [a, b] = [await open(repo()), await open(repo())];
    await a.close();
    await b.close();
  });
});

describe("the office lock", () => {
  const dir = () => join(realpathSync(mkdtempSync(join(tmpdir(), "cubicle-lockfile-"))), ".cubicle");

  it("is held until released, and released only once", () => {
    const d = dir();
    const lock = lockOffice(d);
    expect(JSON.parse(readFileSync(join(d, "office.lock"), "utf8"))).toMatchObject({ pid: process.pid });
    expect(() => lockOffice(d)).toThrow(/already running for this repo/);
    lock.release();
    lock.release();
    lockOffice(d).release();
  });

  it("takes over a lock left by an office that crashed", () => {
    const d = dir();
    lockOffice(d); // never released, like a killed process
    const next = lockOffice(d, { alive: () => false });
    expect(JSON.parse(readFileSync(join(d, "office.lock"), "utf8")).pid).toBe(process.pid);
    next.release();
    expect(existsSync(join(d, "office.lock"))).toBe(false);
  });

  it("takes over a lock whose process number now belongs to another program, and only then", () => {
    const d = dir();
    lockOffice(d).release();
    const path = join(d, "office.lock");
    const left = (lock: object) => writeFileSync(path, JSON.stringify(lock));
    const deps = { alive: () => true, processStart: () => "Tuesday" };

    left({ pid: 4321, processStart: "Monday" });
    lockOffice(d, deps).release();

    for (const lock of [{ pid: 4321, processStart: "Tuesday" }, { pid: 4321 }]) {
      left(lock); // the same process, or a lock from an older Cubicle that doesn't say
      expect(() => lockOffice(d, deps)).toThrow(`If process 4321 isn't Cubicle, delete ${path} and try again.`);
    }
    left({ pid: 4321, processStart: "Monday" });
    expect(() => lockOffice(d, { ...deps, processStart: () => null })).toThrow(/already running/); // the system doesn't say: play safe
  });

  it("takes over a lock with its own process number, as in a container restarted after a crash", () => {
    const d = dir();
    lockOffice(d).release();
    writeFileSync(join(d, "office.lock"), JSON.stringify({ pid: process.pid }));
    lockOffice(d).release();
  });

  it.skipIf(process.platform === "win32")("knows a process by when it started", () => {
    expect(processStart(process.pid)).toBeTruthy();
    expect(processStart(process.pid)).toBe(processStart(process.pid));
    expect(processStart(process.ppid)).not.toBeNull();
    expect(processStart(2 ** 30)).toBeNull();
  });

  it("waits for a lock still being written, but not forever", () => {
    const d = dir();
    lockOffice(d).release();
    const path = join(d, "office.lock");
    writeFileSync(path, ""); // another office between creating the file and writing its pid
    expect(() => lockOffice(d)).toThrow(/Another Cubicle is starting for this repo right now/);
    utimesSync(path, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    lockOffice(d).release(); // a minute later it's a leftover, not a start
  });

  it("never removes another office's lock", () => {
    const d = dir();
    const lock = lockOffice(d);
    writeFileSync(join(d, "office.lock"), JSON.stringify({ pid: 999_999 })); // taken over meanwhile
    lock.release();
    expect(JSON.parse(readFileSync(join(d, "office.lock"), "utf8")).pid).toBe(999_999);
  });
});
