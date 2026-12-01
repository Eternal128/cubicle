import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { type App, createApp } from "../src/server/app.js";
import { configSchema } from "../src/shared/schemas.js";

/** A demo-mode app on a free port, with instant steps. */
export async function demoApp(overrides: { workers?: number; stepMs?: number; reviewer?: boolean } = {}): Promise<App> {
  return createApp({
    // The demo team comes with QA and a reviewer; reviewer: false leaves the reviewer out.
    config: configSchema.parse({ workers: overrides.workers ?? 2, ...(overrides.reviewer === false ? { reviewer: { enabled: false } } : {}) }),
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
