import { LEAD_NAME, WORKER_NAMES } from "../../shared/names.js";
import type { AgentStatus } from "../../shared/types.js";

// One calm colour per person, readable with white initials in both themes.
const PALETTE: Record<string, string> = {
  [LEAD_NAME]: "#4b4bd8",
  Ada: "#d9622b",
  Linus: "#1f8a8a",
  Grace: "#c2417a",
  Alan: "#5b7f2a",
  Barbara: "#8a5cd6",
  Dennis: "#b8860b",
  Margaret: "#2f6fb5",
  Ken: "#a0522d",
};

export function agentColor(name: string): string {
  return PALETTE[name] ?? "#6b6b76";
}

export const STATUS_LABEL: Record<AgentStatus, string> = {
  off: "Off",
  idle: "Free",
  thinking: "Thinking",
  working: "Working",
  waiting: "Waiting for you",
  error: "Stuck",
};

export const ALL_NAMES = [LEAD_NAME, ...WORKER_NAMES];
