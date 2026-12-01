import { describe, expect, it } from "vitest";
import { appendOutput, DemoConsoles, demoConsoleOutput, localUrls, MAX_LINES, readSince, stripAnsi } from "../../src/server/core/console-text.js";

const buffer = () => ({ lines: [] as string[], partial: "", dropped: 0 });

describe("console output", () => {
  it("splits chunks into lines, holding a partial line until it's finished", () => {
    const b = buffer();
    appendOutput(b, "hel");
    expect(b.lines).toEqual([]);
    appendOutput(b, "lo\r\nwor");
    expect(b.lines).toEqual(["hello"]);
    appendOutput(b, "ld", true);
    expect(b.lines).toEqual(["hello", "world"]);
  });

  it("keeps the last lines, with cursors that stay valid", () => {
    const b = buffer();
    appendOutput(b, `${Array.from({ length: MAX_LINES + 10 }, (_, i) => `l${i}`).join("\n")}\n`);
    expect(b.lines).toHaveLength(MAX_LINES);
    expect(b.dropped).toBe(10);
    expect(readSince(b, 0).lines[0]).toBe("l10");
    expect(readSince(b, MAX_LINES + 9)).toEqual({ lines: [`l${MAX_LINES + 9}`], next: MAX_LINES + 10 });
  });

  it("strips colour codes and finds local addresses", () => {
    expect(stripAnsi("\u001b[32m✓\u001b[39m pass")).toBe("✓ pass");
    expect(localUrls("  ➜  Local:   http://localhost:5173/ and http://127.0.0.1:3000 but not https://example.com")).toEqual([
      "http://localhost:5173/",
      "http://127.0.0.1:3000",
    ]);
  });

  it("gives the demo plausible, honest output", () => {
    expect(demoConsoleOutput("git status", "feat/x").lines[0]).toBe("On branch feat/x");
    expect(demoConsoleOutput("rm -rf /", null).lines[0]).toMatch(/pretend repo/);
    const consoles = new DemoConsoles(() => "feat/y");
    const run = consoles.start("ada", "npm test", "/demo");
    expect(consoles.read(run.id, 0)).toMatchObject({ done: true, exitCode: 0 });
    expect(consoles.list("ada")).toHaveLength(1);
  });
});
