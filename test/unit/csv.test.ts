// The CSV writer behind the audit export: RFC 4180 quoting, and no cell
// that a spreadsheet would run as a formula.
import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "../../src/server/core/csv.js";

describe("toCsv", () => {
  it("writes a header and rows, each line ending in CRLF", () => {
    expect(toCsv(["id", "usd"], [["a", 1.5], ["b", 0]])).toBe("id,usd\r\na,1.5\r\nb,0\r\n");
  });

  it("quotes a name with a comma", () => {
    expect(toCsv(["title"], [["Add dark mode, with a toggle"]])).toBe('title\r\n"Add dark mode, with a toggle"\r\n');
  });

  it("doubles quotes inside a quoted cell", () => {
    expect(toCsv(["title"], [['Fix the "Save" button']])).toBe('title\r\n"Fix the ""Save"" button"\r\n');
  });

  it("quotes line breaks, so a multi-line description stays one cell", () => {
    expect(csvCell("one\ntwo")).toBe('"one\ntwo"');
    expect(csvCell("one\r\ntwo")).toBe('"one\r\ntwo"');
  });

  it("leaves empty cells for null and undefined, and writes booleans and numbers as is", () => {
    expect(toCsv(["a", "b", "c", "d"], [[null, undefined, true, -1]])).toBe("a,b,c,d\r\n,,true,-1\r\n");
  });

  it("never hands a spreadsheet a formula from agent-written text", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-rf")).toBe("'-rf");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("a = b")).toBe("a = b");
  });
});
