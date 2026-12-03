// The engineering blog's posts, read from the Markdown files in
// docs/decisions/blog: each one's title, date, byline, summary and body.
// Pure, so it's unit-tested without a browser; Blog.tsx feeds it the files.
import { REPO_URL } from "../ui/site.js";
import { type Block, type Inline, parseMarkdown, plainText } from "./markdown.js";

export interface Post {
  slug: string;
  title: string;
  /** "2026-12-01", from the file name. */
  date: string;
  author: string;
  /** The rest of the italic line under the title, after its date and author: the ADRs it explains, with their links. */
  credits: Inline[];
  /** What the post explains, from the byline: "ADRs 010 and 011". Empty if it names nothing. */
  about: string;
  /** The first paragraph, as plain text. */
  summary: string;
  minutes: number;
  /** Everything after the title and byline. */
  body: Block[];
}

const POST_FILE = /^(\d{4}-\d{2}-\d{2})-([\w-]+)\.md$/;
const BLOG_ON_GITHUB = `${REPO_URL}/blob/main/docs/decisions/blog/`;

/** Reads one post. Returns null for files that aren't posts (the README). */
export function readPost(fileName: string, source: string): Post | null {
  const name = POST_FILE.exec(fileName);
  if (!name) return null;
  const blocks = parseMarkdown(source);
  const titleAt = blocks.findIndex((b) => b.kind === "heading" && b.level === 1);
  const titleBlock = blocks[titleAt];
  const title = titleBlock?.kind === "heading" ? plainText(titleBlock.text) : name[2]!.replace(/-/g, " ");

  let rest = titleAt >= 0 ? blocks.slice(titleAt + 1) : blocks;
  let byline: Inline[] = [];
  const first = rest[0];
  // The byline is a paragraph that's one italic run: *date · author · ADRs*.
  if (first?.kind === "paragraph" && first.text.length === 1 && first.text[0]!.kind === "em") {
    byline = first.text[0]!.children;
    rest = rest.slice(1);
  }

  const parts = plainText(byline).split(" · ");
  const lead = rest.find((b) => b.kind === "paragraph");
  const words = plainText(rest.flatMap(blockRuns)).split(/\s+/).filter(Boolean).length;
  return {
    slug: `${name[1]}-${name[2]}`,
    title,
    date: name[1]!,
    author: parts.length >= 2 ? parts[1]!.trim() : "",
    credits: dropPrefix(byline, parts.slice(0, 2).join(" · ").length + 3),
    about: parts.slice(2).join(" · ").trim(),
    summary: lead?.kind === "paragraph" ? plainText(lead.text) : "",
    minutes: Math.max(1, Math.round(words / 230)),
    body: rest,
  };
}

/** The runs after their first `chars` characters of text: "date · author · " off the byline. */
function dropPrefix(runs: Inline[], chars: number): Inline[] {
  const out: Inline[] = [];
  let left = chars;
  for (const run of runs) {
    if (left <= 0) out.push(run);
    else if (run.kind === "text") {
      if (run.text.length > left) out.push({ kind: "text", text: run.text.slice(left) });
      left -= run.text.length;
    } else return runs; // the byline isn't "date · author · …"; keep it whole
  }
  return left > 0 ? [] : out;
}

function blockRuns(block: Block): Inline[] {
  switch (block.kind) {
    case "heading":
    case "paragraph":
      return block.text;
    case "list":
      return block.items.flatMap((item) => [...item, { kind: "text", text: " " } as const]);
    case "table":
      return [...block.head, ...block.rows.flat()].flatMap((cell) => [...cell, { kind: "text", text: " " } as const]);
    case "code":
      return [{ kind: "text", text: block.text }];
    case "rule":
      return [];
  }
}

/**
 * Newest first. Posts from the same day keep the order of the blog's index
 * (its table lists them oldest first), and a post missing from the index
 * counts as the newest of its day.
 */
export function sortPosts(posts: Post[], indexOrder: string[]): Post[] {
  const rank = (p: Post) => {
    const at = indexOrder.indexOf(p.slug);
    return at === -1 ? Number.MAX_SAFE_INTEGER : at;
  };
  return [...posts].sort((a, b) => b.date.localeCompare(a.date) || rank(b) - rank(a));
}

/** The blog README: its opening paragraph, and the posts its table lists, in order. */
export function readIndex(source: string): { lede: string; order: string[] } {
  const blocks = parseMarkdown(source);
  const lede = blocks.find((b) => b.kind === "paragraph");
  const order = [...source.matchAll(/\]\((?:\.\/)?(\d{4}-\d{2}-\d{2}-[\w-]+)\.md\)/g)].map((m) => m[1]!);
  return { lede: lede?.kind === "paragraph" ? plainText(lede.text) : "", order };
}

export type Target = { kind: "post"; slug: string } | { kind: "external"; href: string };

/**
 * Where a link in a post goes. Another post opens here; everything else (ADRs,
 * source files, pull requests) opens on GitHub, as the Markdown meant it.
 */
export function resolveLink(href: string): Target {
  const post = /^(?:\.\/)?(\d{4}-\d{2}-\d{2}-[\w-]+)\.md(?:#.*)?$/.exec(href);
  if (post) return { kind: "post", slug: post[1]! };
  try {
    return { kind: "external", href: new URL(href, BLOG_ON_GITHUB).href };
  } catch {
    return { kind: "external", href: BLOG_ON_GITHUB };
  }
}

/** "2026-12-01" → "1 Dec 2026". Fixed to English and UTC, so it reads the same everywhere. */
export function formatDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
