// Short, human lines about what an agent is doing ("Editing src/app.ts"), for
// the speech bubble and the log. Shared by the runtimes' parsers (Claude
// Code's stream-json and Codex's JSONL), so every agent reads the same way in
// the office. Pure functions, no I/O.

const MAX_SUMMARY = 70;

/** One line, at most `max` characters. */
export function clip(text: string, max = MAX_SUMMARY): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** The first line of `text`, at most 200 characters: enough for a log line. */
export function firstLine(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

/**
 * A path as a person would say it: relative to the agent's folder when it's
 * inside it ("src/app.ts"), otherwise the last two segments.
 */
export function shortPath(path: string, cwd?: string): string {
  if (cwd && path.startsWith(`${cwd.replace(/\/+$/, "")}/`)) return path.slice(cwd.replace(/\/+$/, "").length + 1);
  return path.split("/").filter(Boolean).slice(-2).join("/") || path;
}

const CUBICLE_TOOLS: Record<string, string> = {
  list_tasks: "Checking the task board",
  create_task: "Writing up a task",
  assign_task: "Handing out a task",
  drop_task: "Dropping a task",
  get_my_task: "Reading the task",
  update_task: "Updating the task",
  open_pull_request: "Opening a pull request",
  reply_to_review: "Replying to the review",
  send_message: "Sending a message",
  ask_human: "Asking you a question",
};

/**
 * A short, human description of a tool call for the speech bubble. `name` is
 * a Claude Code tool name ("Edit", "Bash") or an MCP tool as
 * `mcp__<server>__<tool>`; other runtimes map their tools onto these.
 */
export function summarizeTool(name: string, input: unknown, cwd?: string): string {
  const args = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const str = (key: string) => (typeof args[key] === "string" ? (args[key] as string) : "");

  const mcp = /^mcp__[^_]+(?:_[^_]+)*?__(.+)$/.exec(name);
  if (mcp) {
    const tool = mcp[1] ?? "";
    if (tool === "send_message" && str("to")) return clip(`Messaging ${str("to")}`);
    if (tool === "create_task" && str("title")) return clip(`New task: ${str("title")}`);
    return CUBICLE_TOOLS[tool] ?? clip(`Using ${tool.replace(/_/g, " ")}`);
  }

  switch (name) {
    case "Read":
      return clip(`Reading ${shortPath(str("file_path"), cwd)}`);
    case "Edit":
    case "MultiEdit":
    case "Write":
    case "NotebookEdit":
      return clip(`Editing ${shortPath(str("file_path") || str("notebook_path"), cwd)}`);
    case "Bash":
      return clip(`Running ${str("description") || str("command")}`);
    case "Grep":
      return clip(`Searching for "${str("pattern")}"`);
    case "Glob":
      return clip(`Looking for ${str("pattern")}`);
    case "TodoWrite":
      return "Planning the steps";
    case "ToolSearch":
      return "Looking up a tool";
    case "Skill":
      return clip(`Reading the ${(str("skill") || "a").replace(/^[^:]+:/, "").replace(/-/g, " ")} skill`);
    case "WebFetch":
    case "WebSearch":
      return "Reading the docs";
    case "Task":
    case "Agent":
      return clip(`Delegating: ${str("description") || "a subtask"}`);
    default:
      return clip(`Using ${name}`);
  }
}
