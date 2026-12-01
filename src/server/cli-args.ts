// Reads `cubicle`'s command line into what to do. Pure, so every case is
// unit-tested without starting anything.
//
// Like `claude "fix the login bug"`, words after `cubicle` are a request for
// the team: `cubicle "Add a dark mode toggle"` opens the office with the team
// already working on it. A lone word is taken as a mistyped command instead
// (`cubicle doctr`), because starting a paid team on "doctr" helps no one.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { sendMessageBody } from "../shared/schemas.js";

export const COMMANDS = ["doctor", "mcp"] as const;

export type CliCommand =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "doctor"; repoDir: string }
  /** `cubicle mcp`: the team as tools for your own Claude Code. */
  | { kind: "mcp"; repoDir: string }
  | {
      kind: "start";
      repoDir: string;
      port: number;
      workers: number | undefined;
      demo: boolean;
      open: boolean;
      /** A request for the lead, sent as soon as the office is up. */
      request: string | null;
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
      version: { type: "boolean", short: "v" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return { kind: "help" };
  if (values.version) return { kind: "version" };

  const repoDir = resolve(cwd, values.repo ?? ".");
  if (positionals[0] === "doctor" && positionals.length === 1) return { kind: "doctor", repoDir };
  if (positionals[0] === "mcp" && positionals.length === 1) return { kind: "mcp", repoDir };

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

  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("--port must be a number from 0 to 65535.");
  const workers = values.workers === undefined ? undefined : Number(values.workers); // .cubicle/config.json's schema checks it

  return { kind: "start", repoDir, port, workers, demo: values.demo, open: !values["no-open"], request };
}
