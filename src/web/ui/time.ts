/** "just now", "3 min ago", "2 h ago", "4 d ago". */
export function timeAgo(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** "21:57": compact enough for the log's time column. */
export function clock(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function usd(value: number): string {
  return `$${value.toFixed(2)}`;
}

/**
 * Spend in dollars, honest about what isn't known: Codex reports tokens but
 * no price, so its share shows as unknown, never as $0.00.
 */
export function spend(costUsd: number, unknown: boolean): string {
  if (!unknown) return usd(costUsd);
  return costUsd > 0 ? `${usd(costUsd)} + unknown` : "Unknown";
}

/** "950", "12.3k", "4.1M": a token count at a glance. */
export function tokenCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}
