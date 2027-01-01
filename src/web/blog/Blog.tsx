// The engineering blog in the hosted demo: the list of posts and one post.
// The posts are the Markdown files in docs/decisions/blog, bundled into this
// module. The app loads it only when someone opens the Blog tab, so the
// office's own bundle stays the same size.
import { useEffect, useMemo, useRef } from "react";
import "./blog.css";
import arrowLeft from "@phosphor-icons/core/regular/arrow-left.svg?raw";
import arrowRight from "@phosphor-icons/core/regular/arrow-right.svg?raw";
import arrowSquareOut from "@phosphor-icons/core/regular/arrow-square-out.svg?raw";
import { SvgIcon } from "../ui/Icon.js";
import { prefersReducedMotion } from "../ui/motion.js";
import { REPO_URL, type Route, routeHref } from "../ui/site.js";
import type { Block, Inline } from "./markdown.js";
import { formatDate, type Post, readIndex, readPost, resolveLink, sortPosts } from "./posts.js";

const FILES = import.meta.glob<string>("../../../docs/decisions/blog/*.md", { query: "?raw", import: "default", eager: true });

const BLOG = (() => {
  const entries = Object.entries(FILES).map(([path, source]) => [path.split("/").pop()!, source] as const);
  const index = readIndex(entries.find(([name]) => name === "README.md")?.[1] ?? "");
  const posts = entries.flatMap(([name, source]) => readPost(name, source) ?? []);
  return { lede: index.lede, posts: sortPosts(posts, index.order) };
})();

const DECISIONS_URL = `${REPO_URL}/tree/main/docs/decisions`;

export function Blog({ route }: { route: Route }) {
  const scroller = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const slug = route.page === "post" ? route.slug : null;
  const post = slug ? BLOG.posts.find((p) => p.slug === slug) : undefined;

  // A new page starts at the top, with focus on its heading for screen readers.
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
    document.title = post ? `${post.title} · Cubicle blog` : slug ? "Post not found · Cubicle blog" : "How Cubicle is built · Cubicle blog";
  }, [slug, post]);

  return (
    <main className="blog" ref={scroller} aria-label="Engineering blog">
      {post ? <PostPage post={post} headingRef={heading} /> : slug ? <NotFound headingRef={heading} /> : <BlogIndex headingRef={heading} />}
    </main>
  );
}

type HeadingRef = React.RefObject<HTMLHeadingElement | null>;

function BlogIndex({ headingRef }: { headingRef: HeadingRef }) {
  const [latest, ...older] = BLOG.posts;
  return (
    <div className="blog-index">
      <header className="blog-intro">
        <p className="blog-eyebrow">Engineering blog</p>
        <h1 ref={headingRef} tabIndex={-1}>
          How Cubicle is built
        </h1>
        {BLOG.lede && <p className="blog-lede">{BLOG.lede}</p>}
        <p className="blog-author">By James William Hanzell, who builds and maintains Cubicle.</p>
        <div className="blog-intro-links">
          <a className="btn small" href={DECISIONS_URL} target="_blank" rel="noreferrer">
            All decision records
            <SvgIcon svg={arrowSquareOut} />
          </a>
          <a className="blog-text-link" href={routeHref({ page: "office" })}>
            Back to the office
          </a>
        </div>
      </header>

      {latest ? (
        <ol className="post-list" aria-label="Posts, newest first">
          <PostRow post={latest} index={0} featured />
          {older.map((post, i) => (
            <PostRow key={post.slug} post={post} index={i + 1} />
          ))}
        </ol>
      ) : (
        <div className="blog-empty-list">
          <p className="blog-empty-title">No posts yet.</p>
          <p>
            Posts are Markdown files in{" "}
            <a href={`${REPO_URL}/tree/main/docs/decisions/blog`} target="_blank" rel="noreferrer">
              docs/decisions/blog
            </a>
            . Add one there and it shows up here.
          </p>
        </div>
      )}
    </div>
  );
}

function PostRow({ post, index, featured = false }: { post: Post; index: number; featured?: boolean }) {
  return (
    <li className={`post-item${featured ? " featured" : ""}`} style={{ "--i": index } as React.CSSProperties}>
      <a className="post-row" href={routeHref({ page: "post", slug: post.slug })}>
        <span className="post-meta">
          {featured && <span className="post-latest">Latest</span>}
          <time dateTime={post.date}>{formatDate(post.date)}</time>
          <span aria-hidden="true">·</span>
          <span>{post.minutes} min read</span>
        </span>
        <span className="post-title">{post.title}</span>
        {post.summary && <span className="post-summary">{post.summary}</span>}
        {post.about && <span className="post-about">{post.about}</span>}
        <span className="post-arrow" aria-hidden="true">
          <SvgIcon svg={arrowRight} />
        </span>
      </a>
    </li>
  );
}

function PostPage({ post, headingRef }: { post: Post; headingRef: HeadingRef }) {
  const sections = useMemo(() => post.body.flatMap((b) => (b.kind === "heading" && b.level === 2 ? [b] : [])), [post]);
  const at = BLOG.posts.indexOf(post);
  const newer = BLOG.posts[at - 1];
  const older = BLOG.posts[at + 1];

  return (
    <>
      <div className="post-progress" aria-hidden="true" />
      <article className="post">
        <aside className="post-aside">
          <a className="post-back" href={routeHref({ page: "blog" })}>
            <SvgIcon svg={arrowLeft} />
            All posts
          </a>
          {sections.length > 1 && (
            <nav className="post-toc" aria-label="On this page">
              <p className="post-toc-title">On this page</p>
              <ol>
                {sections.map((s) => (
                  <li key={s.id}>
                    <a
                      href={`#/blog/${post.slug}`}
                      onClick={(e) => {
                        // The hash holds the page, so jump to the section by hand.
                        e.preventDefault();
                        const target = document.getElementById(s.id);
                        target?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
                        target?.focus({ preventScroll: true });
                      }}
                    >
                      <Runs runs={s.text} />
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
        </aside>

        <div className="post-main">
          <header className="post-head">
            <p className="post-meta">
              <time dateTime={post.date}>{formatDate(post.date)}</time>
              <span aria-hidden="true">·</span>
              <span>{post.minutes} min read</span>
            </p>
            <h1 ref={headingRef} tabIndex={-1}>
              {post.title}
            </h1>
            {(post.author || post.credits.length > 0) && (
              <p className="post-byline">
                {post.author && <span className="post-author">By {post.author}</span>}
                {post.author && post.credits.length > 0 && <span aria-hidden="true"> · </span>}
                <Runs runs={post.credits} />
              </p>
            )}
          </header>

          <div className="prose">
            {post.body.map((block, i) => (
              <BlockView key={i} block={block} />
            ))}
          </div>

          {(newer || older) && (
            <nav className="post-pager" aria-label="More posts">
              {older ? (
                <a className="pager-link" href={routeHref({ page: "post", slug: older.slug })}>
                  <span className="pager-label">Older</span>
                  <span className="pager-title">{older.title}</span>
                </a>
              ) : (
                <span />
              )}
              {newer && (
                <a className="pager-link next" href={routeHref({ page: "post", slug: newer.slug })}>
                  <span className="pager-label">Newer</span>
                  <span className="pager-title">{newer.title}</span>
                </a>
              )}
            </nav>
          )}
        </div>
      </article>
    </>
  );
}

function NotFound({ headingRef }: { headingRef: HeadingRef }) {
  return (
    <div className="blog-index">
      <header className="blog-intro">
        <p className="blog-eyebrow">Engineering blog</p>
        <h1 ref={headingRef} tabIndex={-1}>
          That post isn't here
        </h1>
        <p className="blog-lede">It may have been renamed. Every post is in the list.</p>
        <div className="blog-intro-links">
          <a className="btn small" href={routeHref({ page: "blog" })}>
            See all posts
          </a>
        </div>
      </header>
    </div>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "heading": {
      const Tag = block.level <= 2 ? "h2" : block.level === 3 ? "h3" : "h4";
      return (
        <Tag id={block.id} tabIndex={-1}>
          <Runs runs={block.text} />
        </Tag>
      );
    }
    case "paragraph":
      return (
        <p>
          <Runs runs={block.text} />
        </p>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag>
          {block.items.map((item, i) => (
            <li key={i}>
              <Runs runs={item} />
            </li>
          ))}
        </Tag>
      );
    }
    case "code":
      return (
        <figure className="prose-code">
          {block.lang && <figcaption>{block.lang}</figcaption>}
          {/* Focusable so a keyboard can scroll long lines. */}
          <pre tabIndex={0}>
            <code>{block.text}</code>
          </pre>
        </figure>
      );
    case "table":
      return (
        <div className="prose-table" tabIndex={0} role="region" aria-label="Table">
          <table>
            <thead>
              <tr>
                {block.head.map((cell, i) => (
                  <th key={i} scope="col">
                    <Runs runs={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, i) => (
                    <td key={i}>
                      <Runs runs={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "rule":
      return <hr />;
  }
}

function Runs({ runs }: { runs: Inline[] }) {
  return (
    <>
      {runs.map((run, i) => (
        <Run key={i} run={run} />
      ))}
    </>
  );
}

function Run({ run }: { run: Inline }) {
  switch (run.kind) {
    case "text":
      return <>{run.text}</>;
    case "code":
      return <code>{run.text}</code>;
    case "strong":
      return (
        <strong>
          <Runs runs={run.children} />
        </strong>
      );
    case "em":
      return (
        <em>
          <Runs runs={run.children} />
        </em>
      );
    case "link": {
      const target = resolveLink(run.href);
      if (target.kind === "post") {
        return (
          <a href={routeHref({ page: "post", slug: target.slug })}>
            <Runs runs={run.children} />
          </a>
        );
      }
      return (
        <a href={target.href} target="_blank" rel="noreferrer">
          <Runs runs={run.children} />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      );
    }
  }
}

