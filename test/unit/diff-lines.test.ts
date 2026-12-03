import { describe, expect, it } from "vitest";
import { commentText, parseDiff, unquote } from "../../src/web/board/diff-lines.js";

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

  it("keeps each file's lines apart when git quotes a name", () => {
    const two = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,1 +1,1 @@",
      "-a",
      "+b",
      'diff --git "a/docs/caf\\303\\251.md" "b/docs/caf\\303\\251.md"',
      "index 1..2 100644",
      '--- "a/docs/caf\\303\\251.md"',
      '+++ "b/docs/caf\\303\\251.md"',
      "@@ -5,1 +5,1 @@",
      "-old",
      "+new",
    ].join("\n");
    const files = parseDiff(two);
    expect(files.map((f) => f.path)).toEqual(["src/a.ts", "docs/café.md"]);
    expect(files[0]!.lines.map((l) => l.text)).toEqual(["@@ -1,1 +1,1 @@", "a", "b"]);
    expect(files[1]!.lines.slice(1)).toEqual([
      { kind: "del", text: "old", line: 5 },
      { kind: "add", text: "new", line: 5 },
    ]);
  });

  it("names files whose names contain ' b/', and new, deleted and binary files", () => {
    const patch = [
      "diff --git a/a b/c.ts b/a b/c.ts",
      "--- a/a b/c.ts",
      "+++ b/a b/c.ts",
      "@@ -1 +1 @@",
      "+x",
      "diff --git a/gone.ts b/gone.ts",
      "deleted file mode 100644",
      "--- a/gone.ts",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-y",
      "diff --git a/logo.png b/logo.png",
      "Binary files a/logo.png and b/logo.png differ",
    ].join("\n");
    expect(parseDiff(patch).map((f) => f.path)).toEqual(["a b/c.ts", "gone.ts", "logo.png"]);
  });

  it("undoes git's quoting of a path", () => {
    expect(unquote('"tab\\there \\"q\\" caf\\303\\251"')).toBe('tab\there "q" café');
    expect(unquote("plain/path.ts")).toBe("plain/path.ts");
  });

  it("has no files for an empty patch", () => {
    expect(parseDiff("")).toEqual([]);
  });

  it("says which removed line a comment means", () => {
    expect(commentText({ kind: "add", text: "x" }, " Why? ")).toBe("Why?");
    expect(commentText({ kind: "del", text: "  const x = 1;" }, "Why?")).toBe('(On the removed line "const x = 1;", numbered as in the old file.)\nWhy?');
  });
});
