// The debrief's highlighted numbers ("Ready for you") sit on a tint of the
// accent, which contrast.test.ts doesn't know about: their labels must stay
// readable there too, WCAG AA (4.5:1) in both themes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../src/web/${path}`, import.meta.url), "utf8");
const tokens = read("styles/tokens.css");
const debrief = read("panels/debrief.css");

const token = (block: string, name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(block)![1]!.trim();
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(color: number[]): number {
  const [r, g, b] = color.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** The ink a highlighted number's label is written in. */
const ink = (/div\.strong > dt \{\s*color: var\(--([\w-]+)\)/.exec(debrief) ?? /\.debrief-stats dt \{[^}]*?color: var\(--([\w-]+)\)/.exec(debrief))![1]!;

describe("the debrief's highlighted labels", () => {
  const darkAt = tokens.indexOf("--surface-2: #1f1f27");
  for (const [theme, block] of [
    ["light", tokens],
    ["dark", tokens.slice(tokens.lastIndexOf("{", darkAt))],
  ] as const) {
    it(`are readable in the ${theme} theme`, () => {
      const [r, g, b, alpha] = /rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/.exec(token(block, "accent-soft"))!.slice(1).map(Number);
      const tint = rgb(token(block, "surface")).map((under, i) => under * (1 - alpha!) + [r, g, b][i]! * alpha!);
      const [hi, lo] = [luminance(tint), luminance(rgb(token(block, ink)))].sort((x, y) => y - x);
      expect((hi! + 0.05) / (lo! + 0.05)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
