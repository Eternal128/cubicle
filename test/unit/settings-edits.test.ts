// What you type in Settings survives: no server replaces another while you
// name it, no command rule loses its spaces, and closing knows about edits.
import { describe, expect, it } from "vitest";
import { type McpServer, type Settings, settingsBody } from "../../src/shared/schemas.js";
import { duplicateServer, linesOf, newServerName, serverDrafts, serversFrom, unsaved } from "../../src/web/panels/settings-edits.js";

const command = (name: string): McpServer => ({ command: name, args: [], env: {}, for: ["worker"] });
const draft = (name: string) => ({ name, server: command(`${name}-mcp`) });
const settings = (extra: object = {}): Settings =>
  settingsBody.parse({ team: [{ name: "Ada", skill: "frontend" }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [], ...extra });

describe("MCP servers in Settings", () => {
  it("keeps both rows while a new name passes through an existing one, and says so on save", () => {
    const rows = [draft("git"), { name: "git", server: command("") }]; // on the way to "github"
    expect(duplicateServer(rows)).toBe('Two MCP servers are called "git". Give each one its own name.');
    expect(duplicateServer([draft("git"), draft("github")])).toBeNull();
  });

  it("goes from settings to rows and back unchanged", () => {
    const servers = { git: command("git-mcp"), db: command("db-mcp") };
    expect(serversFrom(serverDrafts(servers))).toEqual(servers);
  });

  it("gives a new server a name that's free", () => {
    expect(newServerName([draft("git")], "server")).toBe("server2");
    // server2 was removed: counting rows alone would call this one server3 too.
    expect(newServerName([draft("git"), draft("server3")], "server")).toBe("server4");
    expect(newServerName([draft("git"), draft("server3")], "remote")).toBe("remote3");
  });
});

describe("lists edited as text", () => {
  it("has one entry per line, spaces inside kept, blank lines dropped", () => {
    expect(linesOf("Bash(npm test:*)\n\n  Bash(make test:*) \n")).toEqual(["Bash(npm test:*)", "Bash(make test:*)"]);
  });
});

describe("unsaved edits", () => {
  const loaded = settings({ mcpServers: { git: command("git-mcp") } });
  const rows = serverDrafts(loaded.mcpServers);

  it("finds none in settings as loaded, or before they load", () => {
    expect(unsaved(loaded, loaded, rows)).toBe(false);
    expect(unsaved(null, null, [])).toBe(false);
  });

  it("finds a changed field and a changed server", () => {
    expect(unsaved(loaded, { ...loaded, agentBudgetUsd: 9 }, rows)).toBe(true);
    expect(unsaved(loaded, loaded, [...rows, draft("db")])).toBe(true);
  });

  it("doesn't count a choice made and then cleared", () => {
    expect(unsaved(loaded, { ...loaded, model: undefined }, rows)).toBe(false);
  });
});
