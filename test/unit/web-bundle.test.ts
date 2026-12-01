// The office UI loads without zod: the server validates everything, so the
// browser only needs the schemas' types. One value import from
// shared/schemas.ts pulls every schema (and zod) into the bundle.
// The hosted demo's engine (src/web/demo) runs the server core, so it may.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const WEB = fileURLToPath(new URL("../../src/web", import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "demo" ? [] : files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("the web bundle", () => {
  it("imports only types from shared/schemas.ts", () => {
    const offenders = files(WEB).filter((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"[./]+\/shared\/schemas\.js"/g)].some(
        ([, wholeType, names]) => !wholeType && names!.split(",").some((n) => n.trim() && !n.trim().startsWith("type ")),
      );
    });
    expect(offenders.map((f) => f.slice(WEB.length + 1))).toEqual([]);
  });
});
