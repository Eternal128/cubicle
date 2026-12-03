import { describe, expect, it } from "vitest";
import { parseIssues } from "../../src/server/workspace/git.js";

describe("reading gh's issue list", () => {
  it("keeps number, title, body, label names and url", () => {
    const json = JSON.stringify([
      { number: 14, title: "Cart total shows NaN", body: "Steps…", labels: [{ name: "bug" }, { name: "good first issue" }], url: "https://github.com/me/shop/issues/14" },
      { number: 9, title: "No body", body: null, labels: [], url: "https://github.com/me/shop/issues/9" },
    ]);
    expect(parseIssues(json)).toEqual([
      { number: 14, title: "Cart total shows NaN", body: "Steps…", labels: ["bug", "good first issue"], url: "https://github.com/me/shop/issues/14" },
      { number: 9, title: "No body", body: "", labels: [], url: "https://github.com/me/shop/issues/9" },
    ]);
  });

  it("leaves out anything malformed instead of trusting it", () => {
    expect(parseIssues("not json")).toBeNull();
    expect(parseIssues('{"number": 1}')).toBeNull();
    expect(parseIssues(JSON.stringify([{ number: "14", title: "x", url: "u" }, { number: 2, title: "ok", url: "u", labels: [{ name: 3 }, "bug"] }]))).toEqual([
      { number: 2, title: "ok", body: "", labels: [], url: "u" },
    ]);
  });
});
