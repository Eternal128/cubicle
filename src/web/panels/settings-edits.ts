// The Settings window's edits, kept as you type them: lists as raw text, and
// MCP servers as rows, not as a record by name. Turned into settings only when
// saving, so a half-typed line or name never costs another entry. Pure.
import type { McpServer, Settings } from "../../shared/schemas.js";

/** One row in the list of extra MCP servers. Two rows may share a name while you type; saving refuses it. */
export interface ServerDraft {
  name: string;
  server: McpServer;
}

export function serverDrafts(servers: Settings["mcpServers"]): ServerDraft[] {
  return Object.entries(servers).map(([name, server]) => ({ name, server }));
}

export function serversFrom(drafts: ServerDraft[]): Settings["mcpServers"] {
  return Object.fromEntries(drafts.map((d) => [d.name, d.server]));
}

/** Saved by name, two servers called the same would leave only one. Returns the sentence to show, or null. */
export function duplicateServer(drafts: ServerDraft[]): string | null {
  const name = drafts.map((d) => d.name).find((n, i, all) => all.indexOf(n) !== i);
  return name === undefined ? null : `Two MCP servers are called "${name}". Give each one its own name.`;
}

/** "server2": the first free name of this kind, counting from the list's length as people expect. */
export function newServerName(drafts: ServerDraft[], kind: "server" | "remote"): string {
  let n = drafts.length + 1;
  while (drafts.some((d) => d.name === `${kind}${n}`)) n++;
  return `${kind}${n}`;
}

/** A list edited as text: one entry per line, without the blanks. */
export function linesOf(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Would closing the window lose something? Left-out and undefined mean the same, so clearing a choice you made isn't a change. */
export function unsaved(loaded: Settings | null, form: Settings | null, drafts: ServerDraft[]): boolean {
  if (!loaded || !form) return false;
  return JSON.stringify(form) !== JSON.stringify(loaded) || JSON.stringify(drafts) !== JSON.stringify(serverDrafts(loaded.mcpServers));
}
