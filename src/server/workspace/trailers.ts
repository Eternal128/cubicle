// Finds AI co-author and attribution lines in commit messages and PR bodies.
// Cubicle refuses to push work that carries them (AGENTS.md, Git rules).

const AI_TOOLS = "claude|anthropic|openai|chatgpt|gpt-|copilot|codex|cursor|gemini|devin";

const PATTERNS = [
  new RegExp(`^\\s*co-authored-by:.*(${AI_TOOLS})`, "im"),
  /generated (with|by) \[?(claude|chatgpt|copilot|codex|cursor|gemini)/i,
];

/** The offending lines in `text`, or an empty list. */
export function findAiAttribution(text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((line) => PATTERNS.some((p) => p.test(line)))
    .map((line) => line.trim());
}

export function hasAiAttribution(text: string): boolean {
  return findAiAttribution(text).length > 0;
}

/** Removes attribution lines and the blank lines they leave at the end. */
export function stripAiAttribution(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !PATTERNS.some((p) => p.test(line)))
    .join("\n")
    .replace(/\s+$/, "");
}
