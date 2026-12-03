// Words for the drawer's "Context left" figure.
import type { ContextUsage } from "../../shared/types.js";
import { tokenCount } from "./time.js";

/** "84% left" with the counts behind it, or "Unknown" when either number wasn't reported: never a guess. */
export function contextLeft(context: ContextUsage | undefined): { text: string; detail: string } {
  if (!context || context.used === null || context.window === null) {
    return { text: "Unknown", detail: "Both context use and window size are needed, and they haven't both been reported" };
  }
  const { used, window } = context;
  const left = Math.max(0, window - used);
  const percent = Math.floor((left / window) * 100);
  return {
    text: `${percent === 0 && left > 0 ? "<1" : percent}% left`,
    detail: `${tokenCount(left)} of ${tokenCount(window)} tokens left`,
  };
}
