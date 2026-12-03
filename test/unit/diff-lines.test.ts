import { describe, expect, it } from "vitest";
import { commentText, parseDiff } from "../../src/web/board/diff-lines.js";

const patch = [
  " src/a.ts | 2 +-",
  "",
  "diff --git a/src/a.ts b/src/a.ts",
  "index 1..2 100644",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -10,3 +10,3 @@ export function a() {",
  " keep",
  "--- old comment",
  "+++counter;",
  " end",
  "",
].join("\n");

describe("reading a patch", () => {
  it("numbers added and kept lines as in the new file, removed ones as in the old", () => {
    const [file] = parseDiff(patch);
    expect(file!.path).toBe("src/a.ts");
    expect(file!.lines.slice(1)).toEqual([
      { kind: "context", text: "keep", line: 10 },
      { kind: "del", text: "-- old comment", line: 11 },
      { kind: "add", text: "++counter;", line: 11 },
      { kind: "context", text: "end", line: 12 },
    ]);
  });

  it("has no files for an empty patch", () => {
    expect(parseDiff("")).toEqual([]);
  });

  it("says which removed line a comment means", () => {
    expect(commentText({ kind: "add", text: "x" }, " Why? ")).toBe("Why?");
    expect(commentText({ kind: "del", text: "  const x = 1;" }, "Why?")).toBe('(On the removed line "const x = 1;", numbered as in the old file.)\nWhy?');
  });
});
