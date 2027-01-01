// Reads `cubicle`'s command line into what to do. Pure, so every case is
// unit-tested without starting anything.
//
// Like `claude "fix the login bug"`, words after `cubicle` are a request for
// the team: `cubicle "Add a dark mode toggle"` opens the office with the team
// already working on it. A lone word is taken as a mistyped command instead
// (`cubicle doctr`), because starting a paid team on "doctr" helps no one,
// and a command with extra words (`cubicle doctor ../api`) is refused for
// the same reason.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { sendMessageBody } from "../shared/schemas.js";

export const COMMANDS = ["doctor", "mcp", "report"] as const;

export type CliCommand =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "doctor"; repoDir: string }
  /** `cubicle mcp`: the team as tools for your own Claude Code. */
  | { kind: "mcp"; repoDir: string }
  /** `cubicle report`: what the team did, what the checks caught, and what it cost. */
  | {
      kind: "report";
      repoDir: string;
      /** Count only what happened from this time on (ms since 1970), or everything. */
      since: number | null;
      /** Print the whole report as JSON instead of text. */
      json: boolean;
      /** Write the audit export's CSV files into this folder. */
      csvDir: string | null;
    }
  | {
      kind: "start";
      repoDir: string;
      port: number;
      workers: number | undefined;
      demo: boolean;
      open: boolean;
      /** A request for the lead, sent as soon as the office is up. */
      request: string | null;
      /** --branch: the request is one ticket, built in parts and shipped on this branch. */
      branch: string | null;
    };

export function parseCli(argv: string[], cwd: string): CliCommand {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      repo: { type: "string" },
      workers: { type: "string" },
      port: { type: "string", default: "4747" },
      demo: { type: "boolean", default: false },
      "no-open": { type: "boolean", default: false },
      branch: { type: "string" },
      since: { type: "string" },
      json: { type: "boolean", default: false },
      csv: { type: "string" },
      version: { type: "boolean", short: "v" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return { kind: "help" };
  if (values.version) return { kind: "version" };

  const repoDir = resolve(cwd, values.repo ?? ".");
  const command = COMMANDS.find((name) => name === positionals[0]);
  if (command) {
    // `cubicle doctor ../api` must never become a request ("doctor ../api")
    // that starts a paid team, so a command takes no other words.
    if (positionals.length > 1) {
      const extra = positionals.slice(1).join(" ");
      throw new Error(
        `\`cubicle ${command}\` takes no other words (got "${extra}"). To use another folder, write \`cubicle ${command} --repo ${extra}\`. To give the team a request that starts with "${command}", put it in quotes.`,
      );
    }
    if (command === "report") {
      const since = values.since === undefined ? null : parseSince(values.since);
      return { kind: "report", repoDir, since, json: values.json, csvDir: values.csv === undefined ? null : resolve(cwd, values.csv) };
    }
    refuseReportOptions(values, command);
    return { kind: command, repoDir };
  }
  refuseReportOptions(values, null);

  const words = positionals.join(" ").trim();
  let request: string | null = null;
  if (words) {
    if (!/\s/.test(words)) {
      throw new Error(`Unknown command "${words}". To give the team a request, write it out in quotes: cubicle "Add a dark mode toggle". Try \`cubicle --help\`.`);
    }
    const parsed = sendMessageBody.shape.text.safeParse(words);
    if (!parsed.success) throw new Error(`The request is too long: ${parsed.error.issues[0]?.message ?? "check it"}.`);
    request = parsed.data;
  }

  const port = /^\d+$/.test(values.port) ? Number(values.port) : NaN; // Number("") is 0, which means "any port"
  if (!(port <= 65535)) throw new Error("--port must be a number from 0 to 65535.");
  const workers = values.workers === undefined ? undefined : Number(values.workers); // .cubicle/config.json's schema checks it

  const branch = values.branch?.trim() || null;
  if (branch && !request) throw new Error(`--branch names the branch for a ticket, so it needs one: cubicle --branch ${branch} "What the ticket asks for".`);

  return { kind: "start", repoDir, port, workers, demo: values.demo, open: !values["no-open"], request, branch };
}

/** `--since 2026-11-01` (the start of that day, UTC) or a full time like `2026-11-01T09:00:00Z`. */
export function parseSince(text: string): number {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const at = dateOnly ? Date.parse(`${text}T00:00:00Z`) : Date.parse(text);
  // A day that doesn't exist (2026-02-30) would otherwise roll over into the next month.
  if (Number.isNaN(at) || (dateOnly && new Date(at).toISOString().slice(0, 10) !== text)) throw new Error(`--since needs a date like 2026-11-01, or a time like 2026-11-01T09:00:00Z (got "${text}").`);
  return at;
}

/** --since, --json and --csv only mean something to `cubicle report`. Anywhere else they'd be silently ignored, so say so. */
function refuseReportOptions(values: { since?: string; json?: boolean; csv?: string }, command: string | null) {
  const used = [values.since !== undefined ? "--since" : null, values.json ? "--json" : null, values.csv !== undefined ? "--csv" : null].filter((o) => o !== null);
  if (used.length === 0) return;
  throw new Error(`${used.join(", ")} only ${used.length === 1 ? "works" : "work"} with \`cubicle report\`${command ? `, not \`cubicle ${command}\`` : ""}.`);
}
