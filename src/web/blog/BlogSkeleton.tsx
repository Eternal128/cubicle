// What the Blog tab shows while its code loads: shapes like the real list,
// so nothing jumps when the posts arrive. In the main bundle, unlike Blog.tsx.

/** While the blog's code loads: rows shaped like the real list. */
export function BlogSkeleton() {
  return (
    <main className="blog" aria-label="Engineering blog" aria-busy="true">
      <div className="blog-index">
        <header className="blog-intro">
          <span className="blog-skeleton" style={{ width: 120, height: 12 }} />
          <span className="blog-skeleton" style={{ width: "80%", height: 34, marginTop: 14 }} />
          <span className="blog-skeleton" style={{ width: "95%", height: 14, marginTop: 18 }} />
          <span className="blog-skeleton" style={{ width: "70%", height: 14, marginTop: 8 }} />
        </header>
        <div className="post-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="post-skeleton">
              <span className="blog-skeleton" style={{ width: 140, height: 11 }} />
              <span className="blog-skeleton" style={{ width: "75%", height: 22, marginTop: 12 }} />
              <span className="blog-skeleton" style={{ width: "100%", height: 13, marginTop: 12 }} />
              <span className="blog-skeleton" style={{ width: "60%", height: 13, marginTop: 6 }} />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
