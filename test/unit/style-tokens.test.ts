// The UI's styles take every colour, font size and corner radius from
// styles/tokens.css, so a theme or a scale change happens in one place, and
// the icons all come from the one set in ui/Icon.tsx.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ICON_NAMES } from "../../src/web/ui/Icon.js";

const css = readFileSync(fileURLToPath(new URL("../../src/web/styles/app.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every declaration of `property` whose value isn't a token (var(...)) or zero. */
function rawValues(property: string): string[] {
  return [...css.matchAll(new RegExp(`(?<![\\w-])${property}:\\s*([^;]+);`, "g"))]
    .map(([, value]) => value!.trim())
    .filter((value) => !/^var\(--[\w-]+\)$/.test(value) && value !== "0" && value !== "inherit");
}

describe("app.css uses the tokens", () => {
  it("has no colour literals", () => {
    expect(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) ?? []).toEqual([]);
  });

  it("takes every font size from the type scale", () => {
    expect(rawValues("font-size")).toEqual([]);
  });

  it("takes every corner radius from the shape tokens", () => {
    expect(rawValues("border-radius")).toEqual([]);
  });
});

describe("icons", () => {
  it("are all SVG", async () => {
    const { Icon } = await import("../../src/web/ui/Icon.js");
    expect(ICON_NAMES.length).toBeGreaterThan(10);
    for (const name of ICON_NAMES) {
      const element = Icon({ name });
      expect(element.props.dangerouslySetInnerHTML.__html, name).toMatch(/^<svg[^>]*viewBox="0 0 256 256"/);
    }
  });
});
