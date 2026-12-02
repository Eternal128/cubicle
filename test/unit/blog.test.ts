// The engineering blog in the hosted demo: reading Markdown posts, where their
// links go, their order, and the hash routes that open them.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, plainText, slugify } from "../../src/web/blog/markdown.js";
import { formatDate, readIndex, readPost, resolveLink, sortPosts } from "../../src/web/blog/posts.js";
import { parseRoute, routeHref } from "../../src/web/ui/site.js";

describe("parseInline", () => {
  it("reads code, bold, italics and links, and leaves the rest as text", () => {
    expect(parseInline("A `git merge` is **never** run, *by design*, see [ADR 007](../007-never-merge.md).")).toEqual([
      { kind: "text", text: "A " },
      { kind: "code", text: "git merge" },
      { kind: "text", text: " is " },
      { kind: "strong", children: [{ kind: "text", text: "never" }] },
      { kind: "text", text: " run, " },
      { kind: "em", children: [{ kind: "text", text: "by design" }] },
      { kind: "text", text: ", see " },
      { kind: "link", href: "../007-never-merge.md", children: [{ kind: "text", text: "ADR 007" }] },
      { kind: "text", text: "." },
    ]);
  });

  it("keeps stars and brackets inside code, and lone stars, as they are", () => {
    expect(parseInline("`a*b*c` and 2 * 3 * 4")).toEqual([
      { kind: "code", text: "a*b*c" },
      { kind: "text", text: " and 2 * 3 * 4" },
    ]);
    expect(plainText(parseInline("[not a link] here"))).toBe("[not a link] here");
  });

  it("formats inside links and bold", () => {
    expect(parseInline("[**the** `fold`](x.md)")).toEqual([
      {
        kind: "link",
        href: "x.md",
        children: [{ kind: "strong", children: [{ kind: "text", text: "the" }] }, { kind: "text", text: " " }, { kind: "code", text: "fold" }],
      },
    ]);
  });
});

describe("parseMarkdown", () => {
  it("reads headings, paragraphs, lists, code and rules", () => {
    const blocks = parseMarkdown(
      ["# Title", "", "One line", "and the next.", "", "## Who merges?", "", "- first", "  carried on", "- second", "", "1. one", "2. two", "", "```ts", "const a = 1;", "", "a | b", "```", "", "---"].join("\n"),
    );
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "paragraph", "heading", "list", "list", "code", "rule"]);
    expect(blocks[1]).toEqual({ kind: "paragraph", text: [{ kind: "text", text: "One line and the next." }] });
    expect(blocks[2]).toMatchObject({ level: 2, id: "who-merges" });
    expect(blocks[3]).toEqual({
      kind: "list",
      ordered: false,
      items: [[{ kind: "text", text: "first carried on" }], [{ kind: "text", text: "second" }]],
    });
    expect(blocks[4]).toMatchObject({ ordered: true });
    expect(blocks[5]).toEqual({ kind: "code", lang: "ts", text: "const a = 1;\n\na | b" });
  });

  it("reads a table, keeping a pipe inside code in its cell", () => {
    const [table] = parseMarkdown("| Option | Problem |\n| --- | --- |\n| `a \\| b` | Slow |\n| **Fold** | None |");
    expect(table).toMatchObject({ kind: "table" });
    if (table?.kind !== "table") throw new Error("not a table");
    expect(table.head.map(plainText)).toEqual(["Option", "Problem"]);
    expect(table.rows.map((r) => r.map(plainText))).toEqual([
      ["a | b", "Slow"],
      ["Fold", "None"],
    ]);
  });

  it("gives repeated headings their own ids", () => {
    const ids = parseMarkdown("## Costs\n\n## Costs").map((b) => (b.kind === "heading" ? b.id : ""));
    expect(ids).toEqual(["costs", "costs-2"]);
    expect(slugify("What it costs, and what would change my mind")).toBe("what-it-costs-and-what-would-change-my-mind");
  });
});

describe("readPost", () => {
  const source = [
    "# One import cost the office 38 KB",
    "",
    "*2026-12-01 · James William Hanzell · ADRs [010](../010-live-messages.md) and [011](../011-turns.md)*",
    "",
    "The office is the first thing you see.",
    "",
    "## The numbers",
    "",
    "More words here.",
  ].join("\n");

  it("takes the title, date, byline, what it explains and its first paragraph", () => {
    const post = readPost("2026-12-01-one-import-cost-38-kb.md", source)!;
    expect(post).toMatchObject({
      slug: "2026-12-01-one-import-cost-38-kb",
      title: "One import cost the office 38 KB",
      date: "2026-12-01",
      about: "ADRs 010 and 011",
      summary: "The office is the first thing you see.",
      minutes: 1,
    });
    expect(post.author).toBe("James William Hanzell");
    // The date shows above the title already, so the byline keeps only what comes after the author, links intact.
    expect(post.credits).toEqual([
      { kind: "text", text: "ADRs " },
      { kind: "link", href: "../010-live-messages.md", children: [{ kind: "text", text: "010" }] },
      { kind: "text", text: " and " },
      { kind: "link", href: "../011-turns.md", children: [{ kind: "text", text: "011" }] },
    ]);
    expect(post.body[0]).toMatchObject({ kind: "paragraph" });
    expect(post.body.some((b) => b.kind === "heading" && b.level === 1)).toBe(false);
  });

  it("skips files that aren't posts", () => {
    expect(readPost("README.md", "# The blog")).toBeNull();
  });
});

describe("sortPosts and readIndex", () => {
  const post = (slug: string) => readPost(`${slug}.md`, `# ${slug}`)!;

  it("puts the newest first, and same-day posts in the index's order", () => {
    const index = readIndex("# Blog\n\nWhy we wrote it.\n\n| a | b |\n| --- | --- |\n| [A](2026-12-01-a.md) | x |\n| [B](2026-12-01-b.md) | x |");
    expect(index).toEqual({ lede: "Why we wrote it.", order: ["2026-12-01-a", "2026-12-01-b"] });
    const sorted = sortPosts([post("2026-12-01-a"), post("2026-12-02-c"), post("2026-12-01-b"), post("2026-12-01-new")], index.order);
    expect(sorted.map((p) => p.slug)).toEqual(["2026-12-02-c", "2026-12-01-new", "2026-12-01-b", "2026-12-01-a"]);
  });
});

describe("resolveLink", () => {
  it("opens another post here, and everything else on GitHub", () => {
    expect(resolveLink("2026-12-01-sandboxing-without-docker.md")).toEqual({ kind: "post", slug: "2026-12-01-sandboxing-without-docker" });
    expect(resolveLink("../020-sandboxed-commands.md")).toEqual({
      kind: "external",
      href: "https://github.com/Eternal128/cubicle/blob/main/docs/decisions/020-sandboxed-commands.md",
    });
    expect(resolveLink("https://github.com/Eternal128/cubicle/pull/31")).toEqual({ kind: "external", href: "https://github.com/Eternal128/cubicle/pull/31" });
  });

  it("formats dates the same everywhere", () => {
    expect(formatDate("2026-12-01")).toBe("1 Dec 2026");
  });
});

describe("site routes", () => {
  it("reads the page from the hash, and anything else is the office", () => {
    expect(parseRoute("#/blog")).toEqual({ page: "blog" });
    expect(parseRoute("#/blog/")).toEqual({ page: "blog" });
    expect(parseRoute("#/blog/2026-12-01-a-post")).toEqual({ page: "post", slug: "2026-12-01-a-post" });
    for (const hash of ["", "#/", "#actions-title", "#/blogs", "#/blog/a/b"]) expect(parseRoute(hash)).toEqual({ page: "office" });
    expect(routeHref({ page: "post", slug: "x" })).toBe("#/blog/x");
  });
});

describe("the real posts", () => {
  const dir = join(__dirname, "../../docs/decisions/blog");
  const files = readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "README.md");

  it("all read with a title, a byline, a summary and a body", () => {
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const post = readPost(file, readFileSync(join(dir, file), "utf8"));
      expect(post, file).not.toBeNull();
      expect(post!.title.length, file).toBeGreaterThan(5);
      expect(post!.author, file).toBe("James William Hanzell");
      expect(post!.summary.length, file).toBeGreaterThan(20);
      expect(post!.body.length, file).toBeGreaterThan(5);
    }
  });

  it("lists every post in the blog's index", () => {
    const { order } = readIndex(readFileSync(join(dir, "README.md"), "utf8"));
    expect(order.sort()).toEqual(files.map((f) => f.replace(/\.md$/, "")).sort());
  });
});
