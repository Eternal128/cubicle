// Checks the built office UI against its size budget. Run after `npm run build:web`.
//
// The budget is the JavaScript and CSS the browser must load before the office
// appears: the entry script, every script it imports statically, and the
// stylesheets. Chunks loaded later with import() (panels, the hosted demo's
// engine) are listed but don't count. Sizes are gzip, as served.
//
// Raise a limit only on purpose, in the same PR as the change that needs it.
// KB here is 1,024 bytes, so it reads a little lower than Vite's kB.
import { readdirSync, readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

// JS was 96 until the debrief: its top-bar button and the small note of when
// you last looked have to load with the office (the summary and the card load
// on demand). The one icon set had already taken the office to 95.8.
// 98 since Ask mode: the chat's Ask or Build choice sits in the composer, which
// shows with the office, and the diff and "Why merge?" actions added to the API
// client came with it. Their panels load on demand.
const BUDGET_KB = { js: 98, css: 18 };

const dir = process.argv[2] ?? "dist/web";
const assets = join(dir, "assets");
const html = readFileSync(join(dir, "index.html"), "utf8");
const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10;
const gz = (file) => gzipSync(readFileSync(join(dir, file))).length;

// What index.html loads up front: its module entry, modulepreloads and stylesheets.
const initial = new Set(
  [...html.matchAll(/<(?:script[^>]*\bsrc|link[^>]*\bhref)="\/?(assets\/[^"]+)"/g)].map(([, file]) => file),
);
// Static imports of the entry chunk ride along too; Vite usually lists them as modulepreload, but follow them to be sure.
const queue = [...initial].filter((f) => f.endsWith(".js"));
while (queue.length) {
  const file = queue.shift();
  const code = readFileSync(join(dir, file), "utf8");
  for (const [, dep] of code.matchAll(/\bimport\s*(?:[\w*{}\s,$]+from\s*)?["']\.\/([^"']+\.js)["']/g)) {
    const path = `assets/${dep}`;
    if (!initial.has(path)) {
      initial.add(path);
      queue.push(path);
    }
  }
}

const rows = readdirSync(assets)
  .filter((f) => /\.(js|css)$/.test(f))
  .map((f) => ({ file: `assets/${f}`, gzip: gz(`assets/${f}`), upfront: initial.has(`assets/${f}`) }))
  .sort((a, b) => Number(b.upfront) - Number(a.upfront) || b.gzip - a.gzip);

const total = (ext) => kb(rows.filter((r) => r.upfront && r.file.endsWith(`.${ext}`)).reduce((s, r) => s + r.gzip, 0));
const js = total("js");
const css = total("css");
const over = [js > BUDGET_KB.js && `JS ${js} KB > ${BUDGET_KB.js} KB`, css > BUDGET_KB.css && `CSS ${css} KB > ${BUDGET_KB.css} KB`].filter(Boolean);

const lines = [
  `### Office UI bundle`,
  ``,
  `Loaded before the office appears (gzip): **JS ${js} KB** of ${BUDGET_KB.js} KB, **CSS ${css} KB** of ${BUDGET_KB.css} KB.`,
  ``,
  `| File | gzip | When |`,
  `| --- | ---: | --- |`,
  ...rows.map((r) => `| ${r.file.replace(/-[\w-]{8}\./, ".")} | ${kb(r.gzip)} KB | ${r.upfront ? "up front" : "on demand"} |`),
];
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);

if (over.length) {
  console.error(`\nOver budget: ${over.join("; ")}. Load the new code on demand, or raise BUDGET_KB in scripts/check-bundle.mjs with a reason in the PR.`);
  process.exit(1);
}
