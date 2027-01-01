// The README's configuration table against the real defaults, so a changed
// default can't leave the README saying something else.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { hiredCheckers } from "../../src/server/core/team.js";
import { CHECKERS } from "../../src/shared/checkers.js";
import { configSchema } from "../../src/shared/schemas.js";

const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
/** The table's rows: the setting names in the first cell, and the default as written. */
const rows = readme
  .slice(readme.indexOf("| Setting | Default | Meaning |"))
  .split("\n\n")[0]!
  .split("\n")
  .slice(2)
  .map((line) => line.split(" | "))
  .map(([names, value]) => ({ names: [...names!.matchAll(/`(\w+)`/g)].map((m) => m[1]!), value: value! }));

it("gives each plain default in the configuration table as it is in the code", () => {
  const defaults = configSchema.parse({}) as Record<string, unknown>;
  const plain = rows.filter((r) => /^(\d+|true|false|`.*`)$/.test(r.value));
  expect(plain.length).toBeGreaterThan(7);
  for (const { names, value } of plain) for (const name of names) expect(value.replace(/[`"]/g, ""), name).toBe(String(defaults[name]));
});

it("says every checker is on by default, as a new team has them", () => {
  const row = rows.find((r) => r.names.includes("qa"))!;
  expect([...row.names].sort()).toEqual(CHECKERS.map((c) => c.role).sort());
  expect(Object.values(hiredCheckers(configSchema.parse({}))).every((c) => c.enabled)).toBe(true);
  expect(row.value).toBe("all on");
});
