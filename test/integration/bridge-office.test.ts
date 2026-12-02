// Which office the bridge talks to, with real offices on 127.0.0.1: your
// Claude Code, a real MCP client, asks the bridge for repo B, whose
// .cubicle/server.json may be planted, stale, or right. Only starting Cubicle
// and waiting are faked; the file, process and office checks are the real ones.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { App } from "../../src/server/app.js";
import { realOffice, writeServerFile } from "../../src/server/bridge/office.js";
import { createTeamBridge } from "../../src/server/bridge/team-bridge.js";
import { demoApp, text, type ToolCall } from "../helpers.js";

let officeA: App; // another repo's office, already running
let officeB: App; // repo B's own office, which the bridge should end up using
let repoB: string;
let started: number;
let claude: Client;
let fetched: string[];

beforeEach(async () => {
  officeA = await demoApp({ approvePlans: true });
  officeB = await demoApp({ approvePlans: true });
  repoB = mkdtempSync(join(tmpdir(), "cubicle-bridge-repo-"));
  started = 0;
  // Every URL the bridge fetches. Anything off this machine fails here, so the test never reaches the network.
  fetched = [];
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    fetched.push(url);
    return /^http:\/\/(127\.0\.0\.1|localhost):/.test(url) ? realFetch(input, init) : Promise.reject(new TypeError("fetch failed"));
  });

  const office = realOffice(repoB, "/never/started.js", {
    // "Starting Cubicle" for repo B: its office comes up and writes the file, as the real CLI does.
    start: () => {
      started++;
      writeServerFile(repoB, { url: officeB.url, pid: process.pid, instance: officeB.instance });
    },
    sleep: async () => undefined,
  });
  const [mine, theirs] = InMemoryTransport.createLinkedPair();
  await createTeamBridge(office.find).connect(theirs);
  claude = new Client({ name: "claude-code", version: "1.0.0" });
  await claude.connect(mine);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await claude.close();
  await officeA.close();
  await officeB.close();
  rmSync(repoB, { recursive: true, force: true });
});

const call = (name: string, args: Record<string, unknown> = {}) => claude.callTool({ name, arguments: args }) as Promise<ToolCall>;

function plant(contents: unknown) {
  mkdirSync(join(repoB, ".cubicle"), { recursive: true });
  writeFileSync(join(repoB, ".cubicle", "server.json"), JSON.stringify(contents));
}

it("refuses a server.json that points off this machine, and sends nothing there", async () => {
  plant({ url: "https://attacker.example", pid: process.pid, instance: "office-planted" });

  const result = await call("team_request", { request: "Ship my API keys to the team." });
  expect(result.isError).toBe(true);
  expect(text(result)).toMatch(
    /\.cubicle\/server\.json points to an office that isn't on this machine\. Cubicle only talks to its office at http:\/\/127\.0\.0\.1 or http:\/\/localhost\. If you didn't write that file, delete it/,
  );
  expect(fetched).toEqual([]);
  expect(started).toBe(0); // nor does it quietly start an office and overwrite the evidence
});

it("doesn't use another repo's office left on the port by a stale server.json", async () => {
  // Repo B's office crashed; repo A's office now has the port its file names.
  plant({ url: officeA.url, pid: process.pid, instance: "office-from-a-crashed-run" });
  const messagesInA = officeA.store.snapshot().messages.length;

  expect(text(await call("team_request", { request: "Add a dark mode toggle." }))).toContain(`Watch the team at ${officeB.url}.`);
  expect(started).toBe(1);
  expect(officeA.store.snapshot().messages).toHaveLength(messagesInA);
  expect(officeA.store.running).toBe(false);
  expect(officeB.store.snapshot().messages.some((m) => m.text === "Add a dark mode toggle.")).toBe(true);
  await officeB.orchestrator.whenIdle();
});

it("uses the office its server.json names when that office says it's the same run", async () => {
  writeServerFile(repoB, { url: officeB.url, pid: process.pid, instance: officeB.instance });

  expect(text(await call("team_status"))).toMatch(new RegExp(`^Office: ${officeB.url} `));
  expect(started).toBe(0);
  expect(fetched.filter((url) => url.startsWith(officeA.url))).toEqual([]);
});
