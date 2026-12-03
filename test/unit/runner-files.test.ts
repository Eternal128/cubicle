import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { writeFileAtomic } from "../../src/server/runtime/atomic-write.js";
import { readExit, readPid } from "../../src/server/runtime/claude-code.js";

const tmp = () => mkdtempSync(join(tmpdir(), "runner-files-"));

describe("readExit", () => {
  it("treats a missing, truncated or wrong-shaped exit.json as not written yet, then reads the complete file", () => {
    const dir = tmp();
    const path = join(dir, "exit.json");
    expect(readExit(dir)).toBeNull();
    writeFileSync(path, "");
    expect(readExit(dir)).toBeNull();
    writeFileSync(path, '{"code":0,"undeliv');
    expect(readExit(dir)).toBeNull();
    writeFileSync(path, '{"code":"0","undelivered":[]}');
    expect(readExit(dir)).toBeNull();
    writeFileSync(path, JSON.stringify({ code: null, undelivered: ["m1"], at: 1 }));
    expect(readExit(dir)).toEqual({ code: null, undelivered: ["m1"] });
  });

  it("ignores a leftover exit.json.tmp", () => {
    const dir = tmp();
    writeFileSync(join(dir, "exit.json.tmp"), '{"code":0,"undelivered":[]}');
    expect(readExit(dir)).toBeNull();
  });
});

describe("readPid", () => {
  it("returns 0 for missing, empty or non-numeric files", () => {
    const dir = tmp();
    expect(readPid(dir)).toBe(0);
    for (const text of ["", "abc", "12x", "-5"]) {
      writeFileSync(join(dir, "runner.pid"), text);
      expect(readPid(dir)).toBe(0);
    }
    writeFileSync(join(dir, "runner.pid"), "4321");
    expect(readPid(dir)).toBe(4321);
  });
});

describe("writeFileAtomic", () => {
  it("overwrites a stale .tmp and leaves only the final file", () => {
    const dir = tmp();
    writeFileSync(join(dir, "exit.json.tmp"), "stale garbage");
    writeFileAtomic(join(dir, "exit.json"), '{"code":0,"undelivered":[]}');
    expect(readdirSync(dir)).toEqual(["exit.json"]);
    expect(readFileSync(join(dir, "exit.json"), "utf8")).toBe('{"code":0,"undelivered":[]}');
  });
});
