// The sandbox for Cubicle's own run of QA's tests: what each OS is told (ADR 026).
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bwrapArgs, forgetTestSandbox, seatbeltProfile, seatbeltShell, testSandbox } from "../../src/server/workspace/test-sandbox.js";

const paths = {
  desk: "/repo/.cubicle/desks/Margaret",
  tmp: "/tmp/cubicle-qa-1",
  secrets: [
    { path: "/home/me/.ssh", dir: true },
    { path: "/home/me/.netrc", dir: false },
  ],
};

describe("macOS (Seatbelt)", () => {
  it("passes every path as a parameter, so a quote in a folder name can't change the profile", () => {
    const shell = seatbeltShell("npm test", { ...paths, desk: '/x/a") (allow network*) ("' });
    expect(shell.cmd).toBe("/usr/bin/sandbox-exec");
    expect(shell.args).toEqual([
      "-D", 'DESK=/x/a") (allow network*) ("',
      "-D", "TMP=/tmp/cubicle-qa-1",
      "-D", "SECRET_0=/home/me/.ssh",
      "-D", "SECRET_1=/home/me/.netrc",
      "-p", seatbeltProfile(2),
      "/bin/sh", "-c", "npm test",
    ]);
    expect(seatbeltProfile(2)).not.toContain("/x/a");
  });

  it("takes away the network, writes outside the desk and temp, key folders, and ways to start apps outside", () => {
    const profile = seatbeltProfile(2);
    expect(profile).toContain("(deny network*)");
    expect(profile).not.toMatch(/allow network/); // not even loopback: Cubicle's API listens there
    expect(profile).toContain("(deny file-write*)");
    expect(profile).toContain('(allow file-write* (subpath (param "DESK")) (subpath (param "TMP"))');
    expect(profile).toContain('(deny file-read* (subpath (param "SECRET_0")))');
    expect(profile).toContain('(deny file-read* (subpath (param "SECRET_1")))');
    expect(profile).toContain("(deny lsopen)");
    expect(profile).toContain("(deny appleevent-send)");
    expect(profile).toContain('(global-name "com.apple.coreservices.launchservicesd")');
    expect(profile).toContain('(global-name "com.apple.SecurityServer")');
  });
});

describe("Linux (bubblewrap)", () => {
  it("mounts everything read-only, then only the desk and the run's temp folder writable, in new namespaces", () => {
    const args = bwrapArgs("npm test", paths);
    expect(args.slice(0, 5)).toEqual(["--die-with-parent", "--unshare-all", "--ro-bind", "/", "/"]);
    expect(args).not.toContain("--share-net"); // a private loopback: the tests' own ports work, nothing else is reachable
    expect(args.join(" ")).toContain("--bind /tmp/cubicle-qa-1 /tmp/cubicle-qa-1 --bind /repo/.cubicle/desks/Margaret /repo/.cubicle/desks/Margaret --chdir /repo/.cubicle/desks/Margaret");
    expect(args.filter((a) => a === "--bind")).toHaveLength(2);
    expect(args.slice(-4)).toEqual(["--", "/bin/sh", "-c", "npm test"]);
  });

  it("empties /tmp and /run, hiding the sockets there, and covers key folders and files", () => {
    const joined = bwrapArgs("npm test", paths).join(" ");
    expect(joined).toContain("--tmpfs /tmp --tmpfs /run");
    expect(joined).not.toContain("/var/run"); // usually a link to /run
    expect(bwrapArgs("npm test", { ...paths, varRunDir: true }).join(" ")).toContain("--tmpfs /var/run");
    expect(joined).toContain("--tmpfs /home/me/.ssh");
    expect(joined).toContain("--ro-bind /dev/null /home/me/.netrc");
    // The writable folders go on last, so nothing covers them.
    expect(joined.indexOf("--tmpfs /tmp")).toBeLessThan(joined.indexOf("--bind /tmp/cubicle-qa-1"));
  });
});

describe("finding a sandbox", () => {
  const PATH = process.env.PATH;
  beforeEach(() => forgetTestSandbox());
  afterEach(() => {
    process.env.PATH = PATH;
    forgetTestSandbox();
  });
  const fails = () => ({ status: 1, stderr: "bwrap: setting up uid map: Permission denied\n" }) as never;

  it("says bubblewrap is missing on Linux without it, and how to fix that", () => {
    process.env.PATH = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-empty-path-")));
    const found = testSandbox("linux");
    expect(found).toEqual({ ok: false, reason: expect.stringMatching(/bubblewrap \(bwrap\) isn't installed.*turn the sandbox off in Settings/) });
  });

  it("says why when bubblewrap is there but doesn't start, tries again next time, and keeps one that worked", () => {
    const bin = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-fake-bwrap-")));
    writeFileSync(join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
    process.env.PATH = bin;
    const works = () => ({ status: 0, stderr: "" }) as never;
    expect(testSandbox("linux", fails)).toEqual({ ok: false, reason: expect.stringMatching(/didn't start \(bwrap: setting up uid map: Permission denied\).*turn the sandbox off/) });
    const found = testSandbox("linux", works);
    expect(found).toMatchObject({ ok: true, kind: "bwrap" });
    expect(testSandbox("linux", fails)).toBe(found);
    if (found.ok) expect(found.wrap("npm test", paths).cmd).toBe(join(bin, "bwrap"));
  });

  it("has none to offer on Windows", () => {
    expect(testSandbox("win32")).toEqual({ ok: false, reason: expect.stringMatching(/can't sandbox commands on win32.*WSL2.*turn the sandbox off/) });
  });
});
