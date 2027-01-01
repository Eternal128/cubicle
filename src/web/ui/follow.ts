// A list that grows at the end (the chat, a log, a console): it follows the
// newest line, unless you've scrolled up to read, and then it stays put.
import { type RefObject, type UIEvent, useLayoutEffect, useRef } from "react";

/** This close to the end still counts as being there. */
const NEAR_PX = 40;

export function atEnd(list: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean {
  return list.scrollHeight - list.scrollTop - list.clientHeight <= NEAR_PX;
}

/**
 * Still following after a scroll? Only moving up stops it. The list can grow
 * between following one entry and hearing about that scroll, and being short
 * of the end then isn't you reading back.
 */
export function stillFollowing(was: boolean, from: number, list: Parameters<typeof atEnd>[0]): boolean {
  return atEnd(list) || (was && list.scrollTop >= from);
}

/**
 * Follow `ref`'s newest entry. `latest` is something that changes with every
 * new entry: not the count, which stands still once a list is at its cap.
 * `always` follows even from further up, for something you just did yourself.
 * Returns the list's onScroll.
 */
export function useFollow(ref: RefObject<HTMLElement | null>, latest: unknown, always = false): (e: UIEvent<HTMLElement>) => void {
  const following = useRef(true);
  const top = useRef(0);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    if (always || following.current) {
      list.scrollTop = list.scrollHeight;
      following.current = true;
    }
    top.current = list.scrollTop;
  }, [ref, latest, always]);
  return ({ currentTarget: list }) => {
    following.current = stillFollowing(following.current, top.current, list);
    top.current = list.scrollTop;
  };
}
