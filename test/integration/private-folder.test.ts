// .cubicle/ holds state, logs, run output and secrets (agent environment
// variables, MCP header tokens, tool secrets). Only the user should read it.
import { chmodSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { saveConfig } from "../../src/server/config.js";
import { setLogFile } from "../../src/server/log.js";
import { makePrivate } from "../../src/server/private.js";
import { configSchema } from "../../src/shared/schemas.js";

const mode = (path: string) => statSync(path).mode & 0o777;

describe.skipIf(process.platform === "win32")("the .cubicle folder stays private", () => {
  it("tightens a folder and secret files that others could read, once", () => {
    const root = mkdtempSync(join(tmpdir(), "cubicle-private-"));
    const dir = join(root, ".cubicle");
    mkdirSync(dir);
    chmodSync(dir, 0o755);
    for (const f of ["config.json", "secrets.json"]) {
      writeFileSync(join(dir, f), "{}");
      chmodSync(join(dir, f), 0o644);
    }
    expect(makePrivate(dir)).toEqual([dir, join(dir, "config.json"), join(dir, "secrets.json")]);
    expect(mode(dir)).toBe(0o700);
    expect(mode(join(dir, "config.json"))).toBe(0o600);
    expect(mode(join(dir, "secrets.json"))).toBe(0o600);
    expect(makePrivate(dir)).toEqual([]); // already private: nothing to do
  });

  it("creates the folder private when it doesn't exist yet", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "cubicle-private-")), ".cubicle");
    makePrivate(dir);
    expect(mode(dir)).toBe(0o700);
  });

  it("saves settings readable only by the user, since they can hold secrets", () => {
    const root = mkdtempSync(join(tmpdir(), "cubicle-private-"));
    saveConfig(root, configSchema.parse({ env: { STRIPE_TEST_KEY: "sk_test_123" } }));
    expect(mode(join(root, ".cubicle", "config.json"))).toBe(0o600);
    expect(mode(join(root, ".cubicle"))).toBe(0o700);
  });

  it("is private from the first run: the error log doesn't create it readable first", () => {
    const repo = mkdtempSync(join(tmpdir(), "cubicle-first-"));
    const dir = join(repo, ".cubicle");
    setLogFile(join(dir, "cubicle.log")); // the CLI does this before the app starts
    setLogFile(null);
    expect(mode(dir)).toBe(0o700);
    expect(makePrivate(dir)).toEqual([]); // nothing to tighten, so no "Made .cubicle/ private" message
  });
});

