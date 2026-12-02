import { describe, expect, it } from "vitest";
import { parseCli } from "../../src/server/cli-args.js";

const cwd = "/work/shop";

describe("parseCli", () => {
  it("starts the office for the current folder by default", () => {
    expect(parseCli([], cwd)).toEqual({ kind: "start", repoDir: cwd, port: 4747, workers: undefined, demo: false, open: true, request: null, branch: null });
  });

  it("takes a request, like claude does, quoted or not", () => {
    expect(parseCli(["Add a dark mode toggle"], cwd)).toMatchObject({ kind: "start", request: "Add a dark mode toggle" });
    expect(parseCli(["add", "dark", "mode", "--demo"], cwd)).toMatchObject({ kind: "start", demo: true, request: "add dark mode" });
    expect(parseCli(["  Fix the login bug  ", "--no-open", "--port", "0"], cwd)).toMatchObject({ request: "Fix the login bug", open: false, port: 0 });
  });

  it("takes a ticket's branch with --branch, and only with a request", () => {
    expect(parseCli(["--branch", "feature/PROJ-12-retry", "PROJ-12: add retry"], cwd)).toMatchObject({ request: "PROJ-12: add retry", branch: "feature/PROJ-12-retry" });
    expect(() => parseCli(["--branch", "feature/PROJ-12-retry"], cwd)).toThrow(/needs one: cubicle --branch feature\/PROJ-12-retry "What the ticket asks for"/);
  });

  it("treats a lone unknown word as a typo, not a request for a paid team", () => {
    expect(() => parseCli(["doctr"], cwd)).toThrow(/Unknown command "doctr"\. To give the team a request, write it out in quotes/);
  });

  it("refuses a request too long for the chat", () => {
    expect(() => parseCli([`Do ${"x".repeat(4000)}`], cwd)).toThrow(/The request is too long: At most 4000 characters/);
  });

  it("keeps doctor, mcp, help and version", () => {
    expect(parseCli(["doctor", "--repo", "../api"], cwd)).toEqual({ kind: "doctor", repoDir: "/work/api" });
    expect(parseCli(["mcp"], cwd)).toEqual({ kind: "mcp", repoDir: cwd });
    expect(parseCli(["--help"], cwd)).toEqual({ kind: "help" });
    expect(parseCli(["-v"], cwd)).toEqual({ kind: "version" });
  });

  it("never turns a command with extra words into a request for a paid team", () => {
    expect(() => parseCli(["doctor", "../api"], cwd)).toThrow(/`cubicle doctor` takes no other words \(got "\.\.\/api"\)\. To use another folder, write `cubicle doctor --repo \.\.\/api`/);
    expect(() => parseCli(["mcp", "serve"], cwd)).toThrow(/`cubicle mcp` takes no other words/);
    // Quoted, it's one word that isn't the command: a request, as before.
    expect(parseCli(["doctor the README's install steps"], cwd)).toMatchObject({ kind: "start", request: "doctor the README's install steps" });
  });

  it("checks the port and passes workers on", () => {
    expect(() => parseCli(["--port", "99999"], cwd)).toThrow(/--port must be a number from 0 to 65535/);
    expect(parseCli(["--workers", "3"], cwd)).toMatchObject({ workers: 3 });
  });
});
