// The HTTP layer: REST for the UI's actions, Server-Sent Events for live
// updates, the per-agent MCP endpoints, and the built UI as static files.
//
// Cubicle controls agents that can change your code, so it only listens on
// 127.0.0.1, refuses requests whose Host isn't this machine, and takes requests
// from a web page only when the page is its own. That blocks DNS rebinding, and
// requests from every other page: a site, or an app on another localhost port.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import type { z } from "zod";
import { answerBody, commentBody, consoleBody, type OfficeIdentity, sendMessageBody, type Settings, settingsBody } from "../../shared/schemas.js";
import type { ConsoleHost } from "../core/console-text.js";
import type { HistoryEvent, ServerEvent, SetupCheck } from "../../shared/types.js";
import type { Orchestrator } from "../core/orchestrator.js";
import { checkEnvConflict, EnvConflictError } from "../core/settings.js";
import type { Store } from "../core/store.js";
import { NotFoundError, ToolError, type ToolHost } from "../core/tool-host.js";
import { TransitionError } from "../core/tasks.js";
import { logError } from "../log.js";
import { handleMcpRequest } from "../mcp/server.js";

const MAX_BODY = 256 * 1024;
const HEARTBEAT_MS = 15_000;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

export interface HttpDeps {
  store: Store;
  tools: ToolHost;
  orchestrator: Orchestrator;
  /** Built UI (dist/web). Null in tests. */
  webRoot: string | null;
  /** Checks an agent's MCP secret (the Authorization header). */
  authorizeMcp: (agentId: string, authorization: string | undefined) => boolean;
  /** The Settings window: read and save (save applies at once and writes .cubicle/config.json). */
  settings?: { get(): Settings; save(body: Settings): void };
  /** The setup checklist (cubicle doctor). */
  setup?: () => Promise<SetupCheck[]>;
  /** Looks at the repo's manifest files again. */
  detectStack?: () => void;
  /** The desk console, and where each agent's commands run. */
  consoles?: ConsoleHost;
  consoleCwd?: (agentId: string) => string;
  /** Recorded events, for replay. */
  history?: () => HistoryEvent[];
  /** This run's id, so `cubicle mcp` can tell this office from another repo's (or an older run's) on the same port. */
  instance?: string;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function hostIsLocal(value: string | undefined): boolean {
  if (!value) return false;
  const host = value.startsWith("[") ? value.slice(0, value.indexOf("]") + 1) : value.split(":")[0];
  return LOCAL_HOSTS.has(host ?? "");
}

/**
 * Is this request from the office's own page, or from no page at all (Claude
 * Code, the bridge)? The port counts: another app on localhost, such as one an
 * agent wrote and you're trying out, must not be able to use this API.
 */
function fromOwnPage(req: IncomingMessage): boolean {
  const { host, origin } = req.headers;
  if (origin !== undefined) return origin === `http://${host?.toLowerCase()}`;
  // Browsers leave Origin out of a page's plain GETs, such as an image, but still say where they came from.
  const site = req.headers["sec-fetch-site"];
  return site === undefined || site === "same-origin" || site === "none";
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "Request body too large");
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Body isn't valid JSON");
  }
}

function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, result.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  return result.data;
}

function send(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

export function createHttpServer(deps: HttpDeps): Server {
  const { store, tools, orchestrator } = deps;

  const routes: { method: string; pattern: RegExp; handle: (req: IncomingMessage, res: ServerResponse, params: string[]) => Promise<void> | void }[] = [
    { method: "GET", pattern: /^\/api\/state$/, handle: (_req, res) => send(res, 200, store.snapshot()) },
    {
      method: "GET",
      pattern: /^\/api\/office$/,
      handle: (_req, res) => {
        if (!deps.instance) throw new HttpError(404, "This office has no id.");
        send(res, 200, { instance: deps.instance } satisfies OfficeIdentity);
      },
    },
    {
      method: "GET",
      pattern: /^\/api\/settings$/,
      handle: (_req, res) => {
        if (!deps.settings) throw new HttpError(404, "Settings aren't available here.");
        send(res, 200, deps.settings.get());
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/settings$/,
      handle: async (req, res) => {
        if (!deps.settings) throw new HttpError(404, "Settings aren't available here.");
        const body = parse(settingsBody, await readJson(req));
        try {
          checkEnvConflict(body);
          deps.settings.save(body);
        } catch (error) {
          throw new HttpError(error instanceof EnvConflictError ? 422 : 400, (error as Error).message);
        }
        send(res, 200, deps.settings.get());
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/agents\/([\w-]+)\/console$/,
      handle: async (req, res, [id]) => {
        if (!deps.consoles || !deps.consoleCwd) throw new HttpError(404, "The console isn't available here.");
        if (!store.agent(id!)) throw new HttpError(404, `No agent ${id}.`);
        const body = parse(consoleBody, await readJson(req));
        try {
          send(res, 200, deps.consoles.start(id!, body.command, deps.consoleCwd(id!)));
        } catch (error) {
          throw new HttpError(409, (error as Error).message);
        }
      },
    },
    {
      method: "GET",
      pattern: /^\/api\/agents\/([\w-]+)\/console$/,
      handle: (_req, res, [id]) => send(res, 200, deps.consoles?.list(id!) ?? []),
    },
    {
      method: "GET",
      pattern: /^\/api\/console\/([\w-]+)$/,
      handle: (req, res, [id]) => {
        if (!deps.consoles) throw new HttpError(404, "The console isn't available here.");
        const since = Number(new URL(req.url ?? "/", "http://localhost").searchParams.get("since") ?? 0);
        send(res, 200, deps.consoles.read(id!, Number.isFinite(since) && since >= 0 ? since : 0));
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/console\/([\w-]+)\/stop$/,
      handle: (_req, res, [id]) => {
        deps.consoles?.stop(id!);
        send(res, 200, { ok: true });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/stack\/detect$/,
      handle: (_req, res) => {
        deps.detectStack?.();
        send(res, 200, store.snapshot().stack ?? null);
      },
    },
    {
      method: "GET",
      pattern: /^\/api\/setup$/,
      handle: async (_req, res) => send(res, 200, deps.setup ? await deps.setup() : []),
    },
    { method: "GET", pattern: /^\/api\/events$/, handle: (req, res) => streamEvents(req, res, store) },
    { method: "GET", pattern: /^\/api\/history$/, handle: (_req, res) => send(res, 200, deps.history?.() ?? []) },
    {
      method: "POST",
      pattern: /^\/api\/team\/start$/,
      handle: (_req, res) => {
        orchestrator.start();
        send(res, 200, { running: true });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/team\/stop$/,
      handle: (_req, res) => {
        orchestrator.stop();
        send(res, 200, { running: false });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/messages$/,
      handle: async (req, res) => {
        const body = parse(sendMessageBody, await readJson(req));
        if (body.branch && body.to) return send(res, 400, { error: "A ticket goes to the lead: leave out `to` when you give a branch." });
        if (body.branch && body.mode === "ask") return send(res, 400, { error: 'A ticket is always built: leave out `mode: "ask"` when you give a branch.' });
        // The team starts only once the message is sure to go through: a refused one mustn't start a stopped team.
        if (body.branch) {
          const ticket = await tools.startTicket(body.text, body.branch);
          if (!store.running) orchestrator.start();
          return send(res, 200, { ok: true, ticketId: ticket.id });
        }
        if (body.to !== undefined && !store.agent(body.to)) throw new HttpError(404, `No agent ${body.to}.`);
        if (!store.running) orchestrator.start();
        tools.humanMessage(body.text, body.to, body.mode);
        send(res, 200, { ok: true });
      },
    },
    { method: "GET", pattern: /^\/api\/issues$/, handle: async (_req, res) => send(res, 200, { issues: await tools.listIssues() }) },
    {
      method: "POST",
      pattern: /^\/api\/issues\/(\d{1,9})\/start$/,
      handle: async (_req, res, [n]) => {
        try {
          await tools.startIssue(Number(n));
        } catch (error) {
          throw new HttpError(409, (error as Error).message);
        }
        // Only once it's handed over: a refused issue mustn't start a stopped team.
        if (!store.running) orchestrator.start();
        send(res, 200, { ok: true });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/actions\/([\w-]+)\/answer$/,
      handle: async (req, res, [id]) => {
        const body = parse(answerBody, await readJson(req));
        await tools.answer(id!, body.answer);
        send(res, 200, { ok: true });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/agents\/([\w-]+)\/(pause|resume|restart)$/,
      handle: (_req, res, [id, action]) => {
        if (!store.agent(id!)) throw new HttpError(404, `No agent ${id}.`);
        if (action === "pause") orchestrator.pause(id!);
        else if (action === "resume") orchestrator.resume(id!);
        else orchestrator.restart(id!);
        send(res, 200, { ok: true });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/actions\/([\w-]+)\/dismiss$/,
      handle: (_req, res, [id]) => {
        tools.dismiss(id!);
        send(res, 200, { ok: true });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/agents\/([\w-]+)\/nudge$/,
      handle: (_req, res, [id]) => {
        if (!store.agent(id!)) throw new HttpError(404, `No agent ${id}.`);
        if (!store.running) orchestrator.start();
        tools.nudge(id!);
        send(res, 200, { ok: true });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/tasks\/([\w-]+)\/done$/,
      handle: async (_req, res, [id]) => {
        await tools.markDone(id!);
        send(res, 200, { ok: true });
      },
    },
    {
      method: "GET",
      pattern: /^\/api\/tasks\/([\w-]+)\/diff$/,
      handle: async (_req, res, [id]) => send(res, 200, await tools.taskDiff(id!)),
    },
    {
      method: "POST",
      pattern: /^\/api\/tasks\/([\w-]+)\/comments$/,
      handle: async (req, res, [id]) => {
        const body = parse(commentBody, await readJson(req));
        await tools.commentOnTask(id!, body);
        if (!store.running) orchestrator.start(); // like a message: the builder should get to it (a refused comment starts nothing)
        send(res, 200, { ok: true });
      },
    },
    {
      method: "POST",
      pattern: /^\/api\/tasks\/sync$/,
      handle: async (_req, res) => {
        const until = tools.githubPausedUntil();
        if (until > Date.now()) {
          const at = new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          throw new HttpError(429, `GitHub asked Cubicle to slow down. It checks again at ${at}.`);
        }
        await tools.syncPullRequests();
        send(res, 200, { ok: true });
      },
    },
    {
      method: "POST",
      pattern: /^\/mcp\/([\w-]+)$/,
      handle: async (req, res, [agentId]) => {
        const agent = store.agent(agentId!);
        if (!agent || !deps.authorizeMcp(agent.id, req.headers.authorization)) throw new HttpError(401, "Unauthorized");
        await handleMcpRequest(req, res, await readJson(req), agent, tools);
      },
    },
  ];

  return createServer((req, res) => {
    void (async () => {
      try {
        if (!hostIsLocal(req.headers.host)) throw new HttpError(403, "Cubicle only accepts requests to localhost");
        const url = new URL(req.url ?? "/", "http://localhost");
        // A link from another page may open the office itself, just not use its API.
        const api = url.pathname.startsWith("/api/") || url.pathname.startsWith("/mcp/");
        if ((api || req.headers.origin !== undefined) && !fromOwnPage(req)) throw new HttpError(403, "Cubicle only accepts requests from its own page");

        let pathMatched = false;
        for (const route of routes) {
          const match = route.pattern.exec(url.pathname);
          if (!match) continue;
          pathMatched = true;
          if (req.method !== route.method) continue; // the same path may have a route for another method
          await route.handle(req, res, match.slice(1));
          return;
        }
        if (pathMatched) throw new HttpError(405, "Method not allowed");
        if (api) throw new HttpError(404, "Not found");
        serveStatic(res, deps.webRoot, url.pathname);
      } catch (error) {
        if (res.headersSent) return res.end();
        if (error instanceof HttpError) return send(res, error.status, { error: error.message });
        if (error instanceof NotFoundError) return send(res, 404, { error: error.message });
        if (error instanceof ToolError || error instanceof TransitionError) return send(res, 409, { error: error.message });
        if (error instanceof Error && /^(Unknown|Already)/.test(error.message)) return send(res, 404, { error: error.message });
        logError(`${req.method} ${req.url}`, error);
        send(res, 500, { error: "Something went wrong in Cubicle" });
      }
    })();
  });
}

function streamEvents(req: IncomingMessage, res: ServerResponse, store: Store) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  const write = (event: ServerEvent) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  write({ type: "snapshot", state: store.snapshot() });
  const unsubscribe = store.subscribe(write);
  const heartbeat = setInterval(() => res.write(": ping\n\n"), HEARTBEAT_MS);
  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}

function serveStatic(res: ServerResponse, webRoot: string | null, pathname: string) {
  if (!webRoot || !existsSync(webRoot)) {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("Cubicle's API is running, but the UI isn't built. Run `npm run build`, or `npm run dev` for development.");
    return;
  }
  const root = resolve(webRoot);
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, "That address isn't a valid URL");
  }
  let file = normalize(join(root, path));
  if (!file.startsWith(root)) throw new HttpError(403, "Forbidden");
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, "index.html"); // SPA fallback
  const immutable = file.includes(`${join(root, "assets")}`);
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
  });
  createReadStream(file).pipe(res);
}
