// Messages you haven't sent yet. They outlive the box you typed them in:
// switching side-panel tabs, hiding the panel or opening another agent
// unmounts it, and what you wrote is there when you come back. Lasts until
// the page reloads.
import { useState } from "react";

const kept = new Map<string, string>();

export function useDraft(key: string): { draft: string; setDraft: (text: string) => void; sent: (text: string) => void } {
  const [draft, show] = useState(() => kept.get(key) ?? "");
  const setDraft = (text: string) => {
    kept.set(key, text);
    show(text);
  };
  return {
    draft,
    setDraft,
    /** `text` was sent: clear the box, unless you've typed something else since. */
    sent: (text) => {
      if (kept.get(key)?.trim() === text) setDraft("");
    },
  };
}
