import { describe, expect, it } from "vitest";
import { CUBICLE_MARKER, commentItem, commentRoute, feedbackNotice, isActionable, newFeedback } from "../../src/server/core/review.js";
import { parseFeedback, parsePrUrl } from "../../src/server/workspace/git.js";
import type { ReviewItem } from "../../src/server/workspace/types.js";

const item = (over: Partial<ReviewItem>): ReviewItem => ({ id: "x", author: "sam", bot: false, kind: "comment", body: "Please rename this.", ...over });

describe("your comments on the diff", () => {
  it("read like a person's line comment", () => {
    const made = commentItem({ id: "comment_1", path: "a.ts", line: 4, body: "Rename.", at: 1 });
    expect(made).toEqual({ id: "comment_1", author: "human", bot: false, kind: "inline", body: "Rename.", path: "a.ts", line: 4 });
    expect(isActionable(made)).toBe(true);
  });

  it("go back from review, straight to a builder holding the task, and otherwise wait", () => {
    const free = { taskId: null };
    const holding = { taskId: "t" };
    expect(commentRoute({ id: "t", status: "review" }, free)).toBe("send_back");
    expect(commentRoute({ id: "t", status: "in_progress" }, holding)).toBe("tell");
    expect(commentRoute({ id: "t", status: "assigned" }, free)).toBe("wait");
    expect(commentRoute({ id: "t", status: "checks" }, holding)).toBe("wait");
  });
});

describe("which review feedback counts", () => {
  it("acts on line comments from people and bots", () => {
    expect(isActionable(item({ kind: "inline" }))).toBe(true);
    expect(isActionable(item({ kind: "inline", bot: true }))).toBe(true);
    expect(isActionable(item({ kind: "inline", body: "  " }))).toBe(false);
  });

  it("acts on a person's review unless it's a bare approval", () => {
    expect(isActionable(item({ kind: "review", state: "CHANGES_REQUESTED", body: "" }))).toBe(true);
    expect(isActionable(item({ kind: "review", state: "COMMENTED" }))).toBe(true);
    expect(isActionable(item({ kind: "review", state: "APPROVED", body: "LGTM" }))).toBe(false);
    expect(isActionable(item({ kind: "review", state: "COMMENTED", body: "" }))).toBe(false);
    expect(isActionable(item({ kind: "review", state: "CHANGES_REQUESTED", bot: true }))).toBe(false);
  });

  it("ignores bot summaries and the agents' own replies", () => {
    expect(isActionable(item({ bot: true }))).toBe(false);
    expect(isActionable(item({ body: `Fixed it.\n${CUBICLE_MARKER}` }))).toBe(false);
    expect(isActionable(item({ kind: "inline", body: `Done ${CUBICLE_MARKER}` }))).toBe(false);
  });

  it("only hands over what hasn't been seen, but remembers everything it read", () => {
    const items = [item({ id: "a" }), item({ id: "b", bot: true }), item({ id: "c" })];
    expect(newFeedback({ reviewSeen: ["a"] }, items)).toEqual({ fresh: [items[2]], seen: ["a", "b", "c"] });
    expect(newFeedback({ reviewSeen: ["a", "b", "c"] }, items).fresh).toEqual([]);
  });
});

describe("the feedback notice", () => {
  it("quotes each comment with where it is and says what to do", () => {
    const notice = feedbackNotice(
      { id: "task_1", title: "Add dark mode", branch: "feat/add-dark-mode", prUrl: "https://github.com/o/r/pull/7" },
      [item({ kind: "inline", author: "coderabbitai", path: "src/theme.ts", line: 12, body: "Use a constant.\nNot a literal." }), item({ kind: "review", state: "CHANGES_REQUESTED", body: "Needs a test." })],
    );
    expect(notice).toMatch(/^Review feedback on PR #7 for task_1 "Add dark mode":/);
    expect(notice).toContain("- coderabbitai on src/theme.ts:12:\n  Use a constant.\n  Not a literal.");
    expect(notice).toContain("- sam (changes requested):\n  Needs a test.");
    expect(notice).toContain("feat/add-dark-mode");
    expect(notice).toMatch(/reply_to_review[\s\S]*open_pull_request again/);
  });

  it("clips very long comments", () => {
    const notice = feedbackNotice({ id: "t", title: "T", branch: "feat/t", prUrl: null }, [item({ body: "y".repeat(5000) })]);
    expect(notice).toContain("your pull request");
    expect(notice.length).toBeLessThan(2500);
  });
});

describe("reading GitHub's review data", () => {
  it("parses a PR link", () => {
    expect(parsePrUrl("https://github.com/Eternal128/cubicle/pull/12")).toEqual({ owner: "Eternal128", repo: "cubicle", number: 12 });
    expect(parsePrUrl("https://github.com/o/r/compare/main...feat/x")).toBeNull();
  });

  it("turns reviews, line comments and comments into feedback, and spots bots", () => {
    const items = parseFeedback(
      [{ id: 1, user: { login: "sam", type: "User" }, state: "CHANGES_REQUESTED", body: "Fix it" }],
      [{ id: 2, user: { login: "coderabbitai[bot]", type: "Bot" }, body: "Nit", path: "a.ts", line: null, original_line: 4 }],
      [{ id: 3, user: null, body: null }],
    );
    expect(items).toEqual([
      { id: "review-1", kind: "review", state: "CHANGES_REQUESTED", body: "Fix it", author: "sam", bot: false },
      { id: "line-2", kind: "inline", body: "Nit", path: "a.ts", line: 4, author: "coderabbitai", bot: true },
      { id: "comment-3", kind: "comment", body: "", author: "someone", bot: false },
    ]);
    expect(parseFeedback(null, {}, "nope")).toEqual([]);
  });
});
