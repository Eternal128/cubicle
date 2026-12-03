// The hosted demo's pages: the office, the engineering blog and one post.
// The page lives in the URL's hash (#/blog, #/blog/<slug>), so links can be
// shared, the back button works, and static hosting needs no rewrites. Any
// other hash (#actions-title) is the office.
import { useEffect, useState } from "react";

export const REPO_URL = "https://github.com/Eternal128/cubicle";

export type Route = { page: "office" } | { page: "blog" } | { page: "post"; slug: string };

export function parseRoute(hash: string): Route {
  const match = /^#\/blog(?:\/([\w-]+))?\/?$/.exec(hash);
  if (!match) return { page: "office" };
  return match[1] ? { page: "post", slug: match[1] } : { page: "blog" };
}

export function routeHref(route: Route): string {
  if (route.page === "blog") return "#/blog";
  if (route.page === "post") return `#/blog/${route.slug}`;
  return "#/";
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(typeof window === "undefined" ? "" : window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
