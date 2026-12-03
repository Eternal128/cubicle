import { describe, expect, it } from "vitest";
import { branchForTask, initials, isPartBranch, isValidBranch, partBranch, slugify, ticketBranchProblem } from "../../src/shared/names.js";

describe("ticket branches", () => {
  it("takes the names ticket trackers make", () => {
    for (const name of ["feature/PROJ-123-add-retry", "bugfix/JIRA-9_fix.login", "PROJ-1", "users/ada/retry+v2"]) {
      expect(ticketBranchProblem(name, "main")).toBeNull();
    }
  });

  it("never takes the base branch, main or master", () => {
    expect(ticketBranchProblem("develop", "develop")).toMatch(/never works on/);
    expect(ticketBranchProblem("main", "develop")).toMatch(/never works on/);
    expect(ticketBranchProblem("Master", "main")).toMatch(/never works on/);
  });

  it("refuses names git doesn't accept", () => {
    for (const name of ["", "a b", "a..b", "a/", "/a", "a//b", "a.lock", "x/.hidden", "-x", "a~1", "a:b", "a@{1}", "x".repeat(121)]) {
      expect(ticketBranchProblem(name, "main")).not.toBeNull();
    }
  });

  it("keeps cubicle/ for the parts, which are never pushed", () => {
    expect(ticketBranchProblem("cubicle/mine", "main")).toMatch(/where Cubicle builds the parts/);
    expect(partBranch("task_ab12", "Retry in the client")).toBe("cubicle/task_ab12/retry-in-the-client");
    expect(partBranch("task_ab12", "Retry", ["cubicle/task_ab12/retry"])).toBe("cubicle/task_ab12/retry-2");
    expect(isPartBranch(partBranch("t", "x"))).toBe(true);
    expect(isValidBranch(partBranch("t", "x"))).toBe(false); // so it can't go through the normal push
  });
});

describe("slugify", () => {
  it("makes lowercase kebab-case", () => {
    expect(slugify("Add a Dark-mode toggle!")).toBe("add-a-dark-mode-toggle");
  });
  it("drops accents and symbols", () => {
    expect(slugify("Café  menü — v2 (beta)")).toBe("cafe-menu-v2-beta");
  });
  it("caps the length without a trailing dash", () => {
    const slug = slugify("a ".repeat(60));
    expect(slug.length).toBeLessThanOrEqual(48);
    expect(slug.endsWith("-")).toBe(false);
  });
  it("falls back to 'task'", () => {
    expect(slugify("!!!")).toBe("task");
  });
});

describe("branchForTask", () => {
  it("prefixes feat/", () => {
    expect(branchForTask("Fix footer links")).toBe("feat/fix-footer-links");
  });
  it("numbers duplicates", () => {
    expect(branchForTask("Fix footer", ["feat/fix-footer", "feat/fix-footer-2"])).toBe("feat/fix-footer-3");
  });
  it("always produces a valid branch", () => {
    for (const title of ["Ünïcode", "   ", "UPPER case", "a/b\\c"]) expect(isValidBranch(branchForTask(title))).toBe(true);
  });
});

describe("isValidBranch", () => {
  it.each(["feat/x", "feat/add-dark-mode", "feat/v2"])("accepts %s", (b) => expect(isValidBranch(b)).toBe(true));
  it.each(["main", "fix/x", "feat/Bad", "feat/a_b", "feat/", "feat/-x", "feat/x-"])("rejects %s", (b) =>
    expect(isValidBranch(b)).toBe(false),
  );
});

describe("initials", () => {
  it("uses the first letter", () => {
    expect(initials("ada")).toBe("A");
    expect(initials("")).toBe("?");
  });
});
