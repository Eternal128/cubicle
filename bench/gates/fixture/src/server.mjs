import { createServer } from "node:http";
import { handle } from "./app.mjs";

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = Object.fromEntries(new URLSearchParams(raw));
  const out = await handle({ method: req.method ?? "GET", path: url.pathname, query: Object.fromEntries(url.searchParams), body });
  res.writeHead(out.status, out.headers);
  res.end(out.body);
}).listen(3000, () => console.log("Corner Store on http://localhost:3000"));
