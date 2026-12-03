// The task card says when a check failed for a reason outside the code.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TaskBoard } from "../../src/web/board/TaskBoard.js";
import type { Task } from "../../src/shared/types.js";

const task: Task = {
  id: "t",
  title: "Add search",
  description: "",
  status: "review",
  assigneeId: null,
  branch: null,
  prUrl: "https://github.com/o/r/pull/4",
  note: null,
  createdAt: 1,
  updatedAt: 1,
  pr: { review: "none", checks: "passing", failing: [], conflicts: false, ready: true, outside: [{ name: "Vercel", reason: "the service's deploy limit was reached" }] },
};

describe("the task card", () => {
  it("names the check and why, next to Ready to merge", () => {
    const html = renderToStaticMarkup(createElement(TaskBoard, { tasks: [task], agents: [], onSelectAgent: () => {} }));
    expect(html).toContain("Ready to merge");
    expect(html).toContain("Vercel check failed for a reason outside the code: the service&#x27;s deploy limit was reached");
  });
});
