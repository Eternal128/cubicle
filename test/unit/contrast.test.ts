// Text colours are readable on every surface, in both themes: WCAG AA,
// 4.5:1 for normal text. Read straight from tokens.css, so a token change
// that makes text too faint fails here.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../src/web/styles/tokens.css", import.meta.url), "utf8");

/** The colour tokens of each theme block (":root", the dark theme). */
function themes(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const tokens = Object.fromEntries([...body!.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, k, v]) => [k!, v!]));
    if (tokens["ink-3"]) out[selector!.trim()] = tokens;
  }
  return out;
}

/** Each theme's tokens as written, so a text token can point at another (var(--working)). */
const themeRaw: Record<string, Record<string, string>> = Object.fromEntries(
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector!.trim(), Object.fromEntries([...body!.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k!, v!.trim()]))]),
);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("text contrast", () => {
  const found = themes();

  it("finds the light and dark themes", () => {
    expect(Object.keys(found)).toHaveLength(2);
  });

  for (const [theme, t] of Object.entries(found)) {
    it(`is readable in ${theme}`, () => {
      const low: string[] = [];
      const color = (name: string) => t[name] ?? (/var\(--([\w-]+)\)/.exec(themeRaw[theme]![name] ?? "")?.[1] ? t[/var\(--([\w-]+)\)/.exec(themeRaw[theme]![name]!)![1]!] : undefined);
      for (const text of ["ink", "ink-2", "ink-3", "accent", "working-text", "waiting-text", "error-text", "qa-ink"]) {
        for (const surface of ["bg", "surface", "surface-2", "sunken"]) {
          const ratio = contrast(color(text)!, t[surface]!);
          if (ratio < 4.5) low.push(`--${text} on --${surface}: ${ratio.toFixed(2)}`);
        }
      }
      expect(low).toEqual([]);
    });
  }
});
