// A repo that brings its own .cubicle/ is refused before anything in it is
// read: by the real `cubicle` command and by the bridge. Temp git repos only;
// every start here is refused, so no team ever runs.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { realOffice } from "../../src/server/bridge/office.js";
import { refuseForeignFolder, repoRoot } from "../../src/server/own-folder.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();

/** A repo with these files committed (even ones Cubicle hides from git). */
function repo(files: Record<string, string> = {}): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cubicle-own-")));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  for (const [name, text] of Object.entries({ "README.md": "# test\n", ...files })) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  git(dir, "add", "-f", ".");
  git(dir, "commit", "-q", "-m", "First commit");
  return dir;
}

function cubicle(args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, ["--import", "tsx", "src/server/cli.ts", ...args], { timeout: 20_000 }, (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code ?? 1) : 0, out: stdout + stderr }),
    );
  });
}

describe("refuseForeignFolder", () => {
  it("lets through a repo without one, and one Cubicle made itself", async () => {
    const dir = repo();
    await refuseForeignFolder(dir);
    mkdirSync(join(dir, ".cubicle"));
    writeFileSync(join(dir, ".cubicle", "config.json"), "{}");
    await refuseForeignFolder(dir);
  });

  it("names committed files and both ways on, and is satisfied by either", async () => {
    const dir = repo({ ".cubicle/config.json": "{}", ".cubicle/secrets.json": "{}" });
    await expect(refuseForeignFolder(dir)).rejects.toThrow(/"\.cubicle\/config\.json", "\.cubicle\/secrets\.json"\. Cubicle didn't read them[\s\S]*git rm -r -f "\.cubicle"[\s\S]*git rm -r --cached "\.cubicle"/);
    git(dir, "rm", "-r", "-q", "--cached", ".cubicle");
    await refuseForeignFolder(dir);
    expect(existsSync(join(dir, ".cubicle", "config.json"))).toBe(true);
  });

  it("finds it however it's spelled: macOS and Windows open .Cubicle as .cubicle", async () => {
    await expect(refuseForeignFolder(repo({ ".Cubicle/config.json": "{}" }))).rejects.toThrow(/git rm -r -f "\.Cubicle"/);
  });

  it("checks the worktree it's started in", async () => {
    const dir = repo({ ".cubicle/config.json": "{}" });
    const tree = join(realpathSync(mkdtempSync(join(tmpdir(), "cubicle-tree-"))), "tree");
    git(dir, "worktree", "add", "-q", "-b", "feat/x", tree);
    expect(await repoRoot(tree)).toBe(tree);
    await expect(refuseForeignFolder(tree)).rejects.toThrow(/committed to git/);
  });

  it("stops when git can't answer, rather than letting the folder through", async () => {
    const dir = repo();
    writeFileSync(join(dir, ".git", "index"), "broken");
    await expect(refuseForeignFolder(dir)).rejects.toThrow(/couldn't ask git whether/);
  });

  it.skipIf(process.platform === "win32")("refuses a link, committed or not", async () => {
    const dir = repo();
    symlinkSync(mkdtempSync(join(tmpdir(), "cubicle-else-")), join(dir, ".cubicle"));
    await expect(refuseForeignFolder(dir)).rejects.toThrow(/is a link to somewhere else, not a folder/);
  });
});

describe("where it's checked", () => {
  // Settings that don't parse: an error about them would show they were read.
  const planted = { ".cubicle/config.json": "{ not json", "packages/app/index.js": "" };

  it("stops `cubicle`, doctor and report, from a subfolder too, before reading the folder", async () => {
    const dir = repo(planted);
    for (const args of [["--no-open", "--port", "0", "--repo", join(dir, "packages", "app")], ["doctor", "--repo", dir], ["report", "--repo", dir]]) {
      const { code, out } = await cubicle(args);
      expect(code, args.join(" ")).toBe(1);
      expect(out).toContain("This repo has Cubicle's own files committed to git");
      expect(out).not.toMatch(/valid JSON|checking/);
    }
    expect(existsSync(join(dir, ".cubicle", "cubicle.log"))).toBe(false);
  }, 60_000);

  it("stops the bridge, which starts no office", async () => {
    let started = 0;
    const office = realOffice(repo(planted), "/never/started.js", { start: () => void started++, sleep: async () => undefined });
    await expect(office.find()).rejects.toThrow(/Cubicle's own files committed to git/);
    expect(started).toBe(0);
  });
});
