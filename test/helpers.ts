import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { type App, createApp } from "../src/server/app.js";
import { CHECKERS, type CheckerRole } from "../src/shared/checkers.js";
import { configSchema } from "../src/shared/schemas.js";

/** A demo-mode app on a free port, with instant steps. */
export async function demoApp(overrides: { workers?: number; stepMs?: number; checkers?: CheckerRole[]; approvePlans?: boolean } = {}): Promise<App> {
  // The demo team comes with every checker; `checkers` hires only those (tests about one role).
  const only = overrides.checkers;
  const checkers = only ? Object.fromEntries(CHECKERS.map((c) => [c.role, { enabled: only.includes(c.role) }])) : {};
  return createApp({
    // Plans start without a click unless a test asks for the approval step: most tests are about what comes after.
    config: configSchema.parse({ workers: overrides.workers ?? 2, ...checkers, approvePlans: overrides.approvePlans ?? false }),
    repoDir: process.cwd(),
    demo: true,
    port: 0,
    webRoot: null,
    demoStepMs: overrides.stepMs ?? 0,
    prSyncMs: 60_000,
  });
}

export async function mcpClient(app: App, agentId: string): Promise<Client> {
  const client = new Client({ name: "test", version: "1.0.0" });
  const url = new URL(`${app.url.replace("localhost", "127.0.0.1")}/mcp/${agentId}`);
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${app.mcpToken(agentId)}` } } }));
  return client;
}

export type ToolCall = { content: { type: string; text?: string }[]; isError?: boolean };

export const text = (result: unknown) => ((result as ToolCall).content[0]?.text ?? "");
