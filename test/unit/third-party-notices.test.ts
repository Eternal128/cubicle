// Every package built into the office's page must have its licence in
// THIRD_PARTY_NOTICES.md: the page ships in the npm package, and bundling
// drops the licence comments.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** The packages imported by what the page is built from: the UI, the shared code and the core (the demo runs it). */
function bundledPackages(): string[] {
  const found = new Set<string>();
  for (const folder of ["src/web", "src/shared", "src/server/core"]) {
    for (const file of readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f))) {
      const source = readFileSync(join(ROOT, folder, file), "utf8");
      for (const [, name] of source.matchAll(/^(?:import\s+|(?:import|export)\b[^;"'`]*?\bfrom\s+)["']((?:@[\w.-]+\/)?[\w-][\w.-]*)(?:\/[^"']*)?["'];/gm)) found.add(name!);
    }
  }
  return [...found].sort();
}

it("gives the full licence of every package built into the page", () => {
  const packages = bundledPackages();
  expect(packages).toEqual(expect.arrayContaining(["@fontsource/pixelify-sans", "react", "react-dom", "zod"]));
  const notices = readFileSync(join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");
  for (const name of packages) {
    const licence = readFileSync(join(ROOT, "node_modules", name, "LICENSE"), "utf8").replaceAll("\r\n", "\n").trim();
    expect(notices.includes(licence), `${name}'s licence is in THIRD_PARTY_NOTICES.md`).toBe(true);
  }
});
