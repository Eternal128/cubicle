// Whether you asked your system for less motion. CSS animations check it in
// app.css; movement started from code asks here.

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
