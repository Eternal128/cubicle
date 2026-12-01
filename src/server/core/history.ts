// The team's history kept in memory, for runs that don't write
// .cubicle/events.jsonl (the demo, and the hosted demo in the browser), so
// replay works there too. Oldest events drop off past the cap.
import type { HistoryEvent } from "../../shared/types.js";
import type { Store } from "./store.js";

export const HISTORY_CAP = 20_000;

export function recordHistory(store: Store, now: () => number = Date.now, cap = HISTORY_CAP): () => HistoryEvent[] {
  const events: HistoryEvent[] = [];
  store.subscribe((event) => {
    // A copy: the store updates some objects in place later (a message's delivery), and
    // history must show them as they were.
    events.push({ ...structuredClone(event), at: now() });
    if (events.length > cap) events.splice(0, events.length - cap);
  });
  return () => events.slice();
}
